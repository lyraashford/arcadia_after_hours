// Arcadia After Hours: the hourly tick.
//   node src/bot.mjs tick      post if this hour is a posting hour; make the day's batch if it's due
//   node src/bot.mjs generate  make a batch right now
//   node src/bot.mjs post      post the next approved image right now
//   node src/bot.mjs preview   print a few prompts (no keys needed)

import { cfg, secrets, localParts, prettyTime, levelForHour } from './config.mjs';
import { roll } from './roll.mjs';
import { makeImage, writePost, plainCaption, isRefusal } from './openai.mjs';
import { postImage, postText, whoAmI } from './x.mjs';
import { usesOAuth2, accessToken } from './xauth.mjs';
import * as inbox from './inbox.mjs';
import { poseKeys } from './poses.mjs';
import { repliesDue, makeReplyIdeas } from './replies.mjs';
import * as gh from './github.mjs';
import { fixedCopy } from './fixes.mjs';
import { formatBatch, parseBatch, markPosted, isBatch, tagOf, restoreImages, christmasNumbers } from './queue.mjs';
import { TAGS, FINISH_TAGS, APOTHECARY_TAGS, XMAS_TAG, LIGHT_TAG, isOutdoor } from './style.mjs';

const log = (...a) => console.log(...a);
const X_KEYS = ['X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_SECRET'];
const has = names => names.every(n => process.env[n]);
const hasX = () => usesOAuth2() || has(X_KEYS);

function need(...names) {
  const missing = names.filter(n => !process.env[n]);
  if (missing.length) throw new Error(`Missing secret(s): ${missing.join(', ')}. Add them under Settings → Secrets and variables → Actions.`);
}

// How many of each level to make, in proportion to the posting hours each level owns.
// Splits a batch across levels by share of posting hours, then caps Level 3 (MAX_LEVEL3; her call,
// Dec 18: 2 a day, matching its 2 posting slots) and gives the rest to Levels 1 and 2 by the same shares.
export function levelMix(size = cfg.batchSize) {
  const counts = { 1: 0, 2: 0, 3: 0 };
  for (const h of cfg.postHours) { const lv = levelForHour(h); if (lv) counts[lv]++; }
  const split = (n, lvs) => {
    const total = lvs.reduce((s, lv) => s + counts[lv], 0);
    if (!total || n <= 0) return lvs.map(lv => ({ lv, n: 0 }));
    const out = lvs.map(lv => { const x = n * counts[lv] / total; return { lv, n: Math.floor(x), r: x - Math.floor(x) }; });
    let left = n - out.reduce((s, o) => s + o.n, 0);
    for (const o of [...out].sort((a, b) => b.r - a.r)) { if (left-- <= 0) break; o.n++; }
    return out;
  };
  if (!(counts[1] + counts[2] + counts[3])) return Array.from({ length: size }, () => null);
  let out = split(size, [1, 2, 3]);
  const l3 = out.find(o => o.lv === 3);
  if (l3.n > cfg.maxLevel3 && (counts[1] + counts[2])) { l3.n = cfg.maxLevel3; out = [...split(size - l3.n, [1, 2]), l3]; }
  return out.sort((a, b) => a.lv - b.lv).flatMap(o => Array(o.n).fill(o.lv));
}

async function pool(tasks, n, fn) {
  const results = new Array(tasks.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (next < tasks.length) { const i = next++; results[i] = await fn(tasks[i], i); }
  }));
  return results;
}

let platesLeft = Infinity, panelsLeft = cfg.maxPanels, subjectsUsed = new Set();
let posesUsed = new Set(), placesUsed = new Set(), ownersUsed = new Set();
export function startBatch() { platesLeft = cfg.maxPlates; panelsLeft = cfg.maxPanels; subjectsUsed = new Set(); posesUsed = new Set(); placesUsed = new Set(); ownersUsed = new Set(); }

// Which Level 2 images have someone's things in them (LEVEL2_WITH_THINGS); the rest are only the old place itself (her idea,
// Dec 27). Spread evenly through the batch. Returns one job per image: { level, things }.
export function batchPlan(mix) {
  const n2 = mix.filter(lv => lv === 2).length, want = Math.min(cfg.level2Things, n2); let k = 0;
  return mix.map(level => {
    if (level !== 2) return { level, things: '' };
    k++; return { level, things: Math.floor(k * want / n2) > Math.floor((k - 1) * want / n2) ? 'yes' : 'no' };
  });
}

// Rolls until it gets a prompt the batch still has room for: botanical plates and Art Nouveau panels are capped and never
// show the same thing twice, a Level 2 has things or doesn't
// as planned, no setting comes up twice (any level), nobody's things turn up in two images, and no pose comes up twice, whoever is doing it.
export function rollFor({ level, things }) {
  let last = null, person = false;
  for (let t = 0; t < 120; t++) {
    const p = roll({ level });
    if (p.finish === 'Botanical plate' && platesLeft <= 0) continue;
    if (p.finish === 'Art Nouveau panel' && panelsLeft <= 0) continue;
    if (p.subject && subjectsUsed.has(p.subject)) continue;
    if (things && p.things && p.things !== things) continue;
    if (cfg.onePlace && p.place && placesUsed.has(p.place)) continue;
    if (cfg.onePerson && p.who && ownersUsed.has(p.who)) continue;
    // A repeat is swapped for another person, never for an empty scene, so the limit doesn't thin the people out.
    if (person && !p.pose && t < 100) continue;
    last = p;
    const keys = cfg.onePose ? poseKeys(p.pose) : [];
    if (keys.some(k => posesUsed.has(k))) { person = true; continue; }
    if (p.finish === 'Botanical plate') platesLeft--;
    if (p.finish === 'Art Nouveau panel') panelsLeft--;
    if (p.subject) subjectsUsed.add(p.subject);
    keys.forEach(k => posesUsed.add(k));
    if (p.place) placesUsed.add(p.place);
    if (p.who) ownersUsed.add(p.who);
    return p;
  }
  return last || roll({ level });
}

async function makeOne(job, i) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const p = rollFor(job);
    try {
      const image = await makeImage(p.prompt, p.ar);
      log(`  #${i + 1} Level ${p.level} · ${p.recipe} · ${p.finish} · ${p.ar} → ${image.size}`);
      return { ...p, image };
    } catch (e) {
      if (isRefusal(e)) { log(`  #${i + 1} declined by the image model, rerolling`); continue; }
      log(`  #${i + 1} failed: ${e.message}`);
      if (/insufficient_quota|billing|401|403/.test(e.message)) throw e;
      return null;
    }
  }
  return null;
}

export async function generate(now = new Date()) {
  need('OPENAI_API_KEY', 'GITHUB_TOKEN');
  const lp = localParts(now);
  const mix = levelMix();
  startBatch();
  log(`Making a batch of ${mix.length} for ${lp.date}…`);
  const made = (await pool(batchPlan(mix), cfg.concurrency, makeOne)).filter(Boolean);
  if (!made.length) throw new Error('No images came back from the image model. Check the OpenAI key, billing and model name.');
  made.sort((a, b) => a.level - b.level);

  await gh.ensureLabel();
  const existing = await gh.releaseByTag(`batch-${lp.date}`);
  const tag = existing ? `batch-${lp.date}-${now.getTime().toString(36)}` : `batch-${lp.date}`;
  const release = await gh.createRelease(tag, `Batch ${lp.date}`, 'Images for the approval issue. Kept as an archive.');

  const items = [];
  const turn = {};
  const rotate = list => { const k = list.join(); turn[k] = (turn[k] ?? (Math.random() * 9 | 0)) + 1; return list[turn[k] % list.length]; };
  // Extra hashtags: Christmas wins; otherwise the finish's own tag about half the time, else the level's.
  // Christmas means the prompt actually has Christmas in it, not just a Christmas roll: botanical
  // plates ignore the season, so a "Christmas" liquorice plate is just liquorice (Dec 18 fix).
  const tagsFor = m => botTags(tagsAll(m));
  const tagsAll = m => {
    const lv = rotate(TAGS[m.level] || TAGS[1]), fin = FINISH_TAGS[m.finish];
    const xmas = m.season === 'xmas' && /\bchristmas\b/i.test(m.prompt);
    const light = !xmas && m.level === 1 && isOutdoor(m.prompt) && Math.random() < 0.5;
    const apo = !xmas && (m.groups || []).includes('apo') && Math.random() < 0.5;
    const first = xmas ? XMAS_TAG : apo ? rotate(APOTHECARY_TAGS) : light ? LIGHT_TAG : fin && Math.random() < 0.5 ? rotate(fin) : lv;
    const out = [cfg.baseTag, first];
    if (cfg.captionStyle === 'none') out.push(first === lv ? (fin ? rotate(fin) : rotate(TAGS[m.level] || TAGS[1])) : lv);
    return [...new Set(out)];
  };
  const used = [];
  for (let k = 0; k < made.length; k++) {
    const m = made[k], n = String(k + 1).padStart(2, '0');
    let post;
    try { post = await writePost(m, m.image, used); }
    catch (e) { log(`  #${n} caption fell back to the scene name (${e.message})`); post = { caption: cfg.captionStyle === 'none' ? '' : plainCaption(m.prompt), alt: '' }; }
    if (post.caption) used.push(post.caption);
    const asset = await gh.uploadAsset(release, `${n}.${m.image.ext}`, m.image.buf, m.image.type);
    items.push({ n, level: m.level, recipe: m.recipe, finish: m.finish, ar: m.ar, prompt: m.prompt, who: m.who || '',
      caption: post.caption, tags: tagsFor(m), alt: post.alt, file: asset.name, url: asset.browser_download_url });
  }
  const meta = items.map(({ url, ...rest }) => rest);
  await gh.uploadAsset(release, 'batch.json', Buffer.from(JSON.stringify(meta, null, 2)), 'application/json');

  let gen = null;
  try { const c = await gh.lastCommitFor('generator/generator.html'); if (c) gen = { ...c, when: prettyTime(new Date(c.date)) }; }
  catch (e) { log(`Couldn't look up the generator version: ${e.message}`); }
  const dateLabel = new Intl.DateTimeFormat('en-US', { timeZone: cfg.tz, weekday: 'long', month: 'long', day: 'numeric' }).format(now);
  const issue = await gh.createIssue(`☾ Batch · ${dateLabel}`, formatBatch({ tag, date: dateLabel, owner: secrets.owner, items, gen }));
  log(`Batch ready for approval: ${issue.html_url}`);
  try { if (await gh.heartbeat(now)) log('Heartbeat committed.'); } catch (e) { log(`Heartbeat skipped: ${e.message}`); }
  return issue;
}

// A batch is due when none has been finished since the most recent BATCH_HOUR
// (7 AM by default). The very first batch doesn't wait for morning.
function lastBatchHour(now) {
  const hourMs = 36e5, top = Math.floor(now.getTime() / hourMs) * hourMs;
  for (let k = 0; k < 48; k++) { const t = top - k * hourMs; if (localParts(new Date(t)).hour === cfg.batchHour) return t; }
  return top;
}

async function batchDueToday(now) {
  if (await gh.finishedBatchSince(lastBatchHour(now))) return false;
  if (localParts(now).hour >= cfg.batchHour) return true;
  return !(await gh.anyBatchRelease());
}

// GitHub often runs scheduled jobs late (an hour isn't unusual), so posting goes by
// slots, not by the clock hour: each posting hour opens a slot, and the first run
// after it opens posts once. A late run still catches its slot; two runs can't double up.
export function slotStart(now = new Date()) {
  const hourMs = 36e5, top = Math.floor(now.getTime() / hourMs) * hourMs;
  for (let k = 0; k < 48; k++) {
    const t = new Date(top - k * hourMs);
    if (cfg.postHours.includes(localParts(t).hour)) return t;
  }
  return null;
}

export function lastPostAt(issues) {
  let last = 0;
  for (const b of issues) for (const m of (b.body || '').matchAll(/<!-- at:(\S+) -->/g)) last = Math.max(last, Date.parse(m[1]) || 0);
  return last;
}

// Picks the next approved, unposted image. Prefers the level that owns this hour;
// with strict, only that level.
export function pickNext(batches, hour, { strict = false } = {}) {
  const want = levelForHour(hour);
  const queue = [];
  for (const b of batches) for (const it of parseBatch(b.body, { dryRun: cfg.dryRun })) if (it.approved && !it.posted) queue.push({ issue: b, it });
  return queue.find(q => q.it.level === want) || (strict ? null : queue[0]) || null;
}

// December 20-25: approved Christmas images go ahead of everything, so none are left over after the day.
// This hour's level first, then any level, oldest batch first. Goes by the slot's own date, so a late run
// of the 10 PM slot on the 25th still counts.
export function pickChristmas(batches, slot) {
  const lp = localParts(slot);
  if (!cfg.christmasFirst || lp.m !== 12 || lp.d < 20 || lp.d > 25) return null;
  const want = levelForHour(lp.hour), queue = [];
  for (const b of batches) {
    const xmas = christmasNumbers(b.body);
    for (const it of parseBatch(b.body, { dryRun: cfg.dryRun })) if (it.approved && !it.posted && xmas.has(it.n)) queue.push({ issue: b, it });
  }
  return queue.find(q => q.it.level === want) || queue[0] || null;
}

// Approved, unposted batch images per level, and her waiting images per level (0 = no level).
export function queueCounts(batches, box) {
  const batch = { 1: 0, 2: 0, 3: 0 }, own = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const b of batches) for (const it of parseBatch(b.body, { dryRun: cfg.dryRun })) if (it.approved && !it.posted && batch[it.level] != null) batch[it.level]++;
  let waitingOk = 0;
  if (box) for (const o of inbox.pendingOwn(box)) { if (o.ready) own[o.level || 0]++; else waitingOk++; }
  return { batch, own, waitingOk };
}

async function refreshPanel(batches, box, now) {
  if (!box) return;
  const { batch, own, waitingOk } = queueCounts(batches, box);
  const mix = {}; for (const lv of levelMix()) if (lv) mix[lv] = (mix[lv] || 0) + 1;
  let gen = null; try { gen = await gh.lastCommitFor('generator/generator.html'); } catch {}
  const body = inbox.withPanel(box.issue.body, inbox.panel({ batch, own, mix, gen, now, waitingOk }));
  if (body !== box.issue.body) { await gh.updateIssue(box.issue.number, { body }); box.issue.body = body; }
  log(`Queue: L1 ${batch[1]}+${own[1]}, L2 ${batch[2]}+${own[2]}, L3 ${batch[3]}+${own[3]}, no level ${own[0]}`);
}

async function signInCheck() {
  if (!hasX()) return '';
  try { if (usesOAuth2()) await accessToken(); const who = await whoAmI().catch(() => ''); return ` · X sign-in OK${who ? ` as @${who}` : ''}`; }
  catch (e) { return ` · X sign-in failed: ${e.message.slice(0, 160)}`; }
}

// Writes a preview reply for each of her new caption-less images, so she can check the
// title, hashtags and alt text and tick "Post it" before anything goes out.
export async function makePreviews(box) {
  if (!cfg.ownPreview || !box || !process.env.OPENAI_API_KEY) return;
  const todo = inbox.pendingOwn(box).filter(o => !o.caption && !o.preview).slice(0, 12);
  const used = [...inbox.previewsOf(box.comments).values()].map(p => p.caption).filter(Boolean);
  for (const own of todo) {
    const id = String(own.comment.id);
    try {
      const img = await inbox.download(own.url);
      const p = await writePost({ level: own.level || 1, finish: 'unknown', prompt: "(No prompt: this is the account owner's own image. Title and describe it from the picture.)" }, img, used);
      const pool = TAGS[own.level] || TAGS[1];
      const tags = botTags([cfg.baseTag, pool[Math.floor(Math.random() * pool.length)]]);
      const body = inbox.previewBody(id, { caption: cfg.captionStyle === 'none' ? '' : p.caption, tags, alt: p.alt, level: own.level });
      const c = await gh.createComment(box.issue.number, body);
      box.comments.push(c || { body });
      if (p.caption) used.push(p.caption);
      log(`Preview written for your image (comment ${id}): ${p.caption}`);
    } catch (e) { log(`Couldn't write a preview for comment ${id} yet (${e.message}). Will try again next run.`); }
  }
}

// HASHTAGS in settings.txt: on = the brand tag plus one more (the old way), brand = BASE_HASHTAG only,
// none = no hashtags (Dec 20, her call: X's Grok-based ranking reads the post and the image itself, so tags
// add nothing). Applied at posting time too, so images already queued with tags post without them.
// Hashtags she types at the end of her own comment's caption always post: those are hers.
function botTags(tags) {
  if (cfg.hashtags === 'none') return [];
  if (cfg.hashtags === 'brand') return [cfg.baseTag];
  return tags || [];
}

// Posts one of her own images. Returns true if this slot was used.
async function postOwn(issue, own, now) {
  const id = String(own.comment.id);
  try {
    const img = await inbox.download(own.url);
    let caption = own.caption, tags = own.tags, alt = '';
    if (own.preview) { caption = own.preview.caption; tags = botTags(own.preview.tags); alt = own.preview.alt; }
    else try {
      const p = await writePost({ level: own.level || 1, finish: 'unknown', prompt: "(No prompt: this is the account owner's own image. Title and describe it from the picture.)" }, img, []);
      if (!caption) caption = p.caption;
      alt = p.alt;
    } catch (e) { log(`Own image: couldn't write a caption or alt text (${e.message})`); }
    const pool = TAGS[own.level] || TAGS[1];
    if (!tags.length) tags = botTags([cfg.baseTag, pool[Math.floor(Math.random() * pool.length)]]);
    const text = postText(caption || '', tags);
    const note = own.extra ? `\n\n(Only the first image in a comment is used. Put the others in comments of their own.)` : '';
    if (cfg.dryRun) {
      const check = await signInCheck();
      await gh.createComment(issue.number, inbox.replyDry(id, text, check, now) + note);
      log(`[dry run] Would post your image (comment ${id}):\n${text}${check}`);
    } else {
      if (!hasX()) throw new Error('the X keys are missing');
      const res = await postImage({ text, buf: img.buf, type: img.type, alt });
      await gh.createComment(issue.number, inbox.replyDone(id, res.url, text, now) + note);
      log(`Posted your image (comment ${id}): ${res.url}`);
      try { // archive the image and everything about it
        const rel = await gh.ownArchive(), stem = `${localParts(now).date}-${id}`, ext = img.type.split('/')[1].replace('jpeg', 'jpg');
        await gh.uploadAsset(rel, `${stem}.${ext}`, img.buf, img.type);
        await gh.uploadAsset(rel, `${stem}.json`, Buffer.from(JSON.stringify({ posted: res.url, posted_at: now.toISOString(), comment: own.comment.html_url, caption, tags, notes: own.notes, alt, text_posted: text }, null, 2)), 'application/json');
      } catch (e) { log(`Archiving your image failed (it still posted): ${e.message}`); }
    }
    return true;
  } catch (e) {
    log(`Your image (comment ${id}) was skipped: ${e.message}`);
    try { await gh.createComment(issue.number, inbox.replySkip(id, e.message)); } catch {}
    return false; // fall back to a batch image this slot
  }
}

export async function post(now = new Date(), { force = false } = {}) {
  need('GITHUB_TOKEN');
  const lp = localParts(now);
  const batches = (await gh.listBatches('open')).filter(b => isBatch(b.body));
  for (const b of batches) {
    const fixed = restoreImages(b.body);
    if (fixed !== b.body) { await gh.updateIssue(b.number, { body: fixed }); b.body = fixed; log(`Restored the pictures in batch #${b.number}.`); }
  }
  let box = null;
  try { box = await inbox.loadInbox(); } catch (e) { log(`Inbox unavailable: ${e.message}`); }
  try { await makePreviews(box); } catch (e) { log(`Previews skipped: ${e.message}`); }
  if (!force && !cfg.dryRun && !hasX()) {
    log('Waiting for the X keys to be added (or set DRY_RUN=true in settings.txt). Not posting yet.');
  } else {
    let due = force, slotHour = lp.hour, slotTime = now;
    if (!force) {
      const slot = slotStart(now);
      if (slot) { slotHour = localParts(slot).hour; slotTime = slot; }
      const last = Math.max(lastPostAt(await gh.recentBatches()), box ? inbox.lastInboxPostAt(box.comments) : 0);
      due = !!slot && last < slot.getTime();
      if (!due) log(slot ? `Already posted for the ${prettyTime(slot)} slot.` : 'No posting hours set.');
      else if (!cfg.postHours.includes(lp.hour)) log(`Catching up the ${prettyTime(slot)} slot (GitHub ran this late).`);
    }
    // Christmas images go first in the days up to and including the 25th.
    // Otherwise her own images jump the line: first hers for this hour's level (or with no level),
    // then batch images of this level, then hers of another level, then any batch image.
    const want = levelForHour(slotHour);
    const tryOwn = async lv => {
      let done = false;
      for (let own; !done && (own = inbox.nextOwn(box, lv));) {
        done = await postOwn(box.issue, own, now);
        box.comments.push({ body: `<!-- inbox-${done ? 'done' : 'skip'}:${own.comment.id} -->` }); // done drops it from the count; skip tries her next one
      }
      return done;
    };
    let next = due ? pickChristmas(batches, slotTime) : null;
    if (next) log(`Christmas first: #${next.it.n} from ${next.issue.title}.`);
    let ownDone = false;
    if (due && !next && box) ownDone = await tryOwn(want);
    if (due && !ownDone && !next) next = pickNext(batches, slotHour, { strict: true });
    if (due && !ownDone && !next && box) ownDone = await tryOwn(null);
    if (due && !ownDone && !next) next = pickNext(batches, slotHour);
    if (due && !ownDone) {
    if (!next) log('Nothing approved and waiting. Skipping this hour.');
    else {
      const { issue, it } = next;
      const tag = tagOf(issue.body);
      const rel = await gh.releaseByTag(tag);
      if (!rel) throw new Error(`Release ${tag} is missing, so #${it.n} can't be posted`);
      const metaAsset = rel.assets.find(a => a.name === 'batch.json');
      const meta = metaAsset ? JSON.parse((await gh.downloadAsset(metaAsset)).toString('utf8')) : [];
      const m = meta.find(x => x.n === it.n) || {};
      const imgAsset = rel.assets.find(a => a.name === m.file) || rel.assets.find(a => a.name.startsWith(`${it.n}.`));
      if (!imgAsset) throw new Error(`The image file for #${it.n} is missing from release ${tag}`);
      // A repaired copy in fixes/ goes up instead of the original.
      const fixed = fixedCopy(tag, it.n);
      if (fixed) log(`Using the repaired copy of #${it.n}.`);
      const buf = fixed ? fixed.buf : await gh.downloadAsset(imgAsset);
      const type = (fixed || imgAsset).name.endsWith('.png') ? 'image/png' : 'image/jpeg';
      const text = postText(it.caption || m.caption || '', botTags(it.tags));
      let note;
      const stamp = ` <!-- at:${now.toISOString()} -->`;
      if (cfg.dryRun) {
        // If the X keys are in, practice runs also check the sign-in, and say so on the line.
        let check = '';
        if (hasX()) {
          try { if (usesOAuth2()) await accessToken(); const who = await whoAmI().catch(() => ''); check = ` · X sign-in OK${who ? ` as @${who}` : ''}`; }
          catch (e) { check = ` · X sign-in failed: ${e.message.slice(0, 160)}`; }
        }
        note = `🧪 dry run ${prettyTime(now)}${check}${stamp}`; log(`[dry run] Would post #${it.n}:\n${text}${check}`);
      }
      else {
        if (!hasX()) throw new Error('The X keys are missing. Add X_CLIENT_ID, X_CLIENT_SECRET and X_REFRESH_TOKEN under Settings → Secrets and variables → Actions.');
        let res;
        try { res = await postImage({ text, buf, type, alt: m.alt }); }
        catch (e) {
          // Put the reason on the image's line so it's readable without the run log.
          // A ⚠️ doesn't count as posted, so the image is tried again next slot.
          const fresh = await gh.getIssue(issue.number);
          const why = e.message.replace(/<!--|-->/g, '').slice(0, 300);
          const lines = restoreImages(fresh.body).split('\n').map(l => l.startsWith(`- [x] **#${it.n}**`) || l.startsWith(`- [X] **#${it.n}**`) ? l.replace(/ · ⚠️.*$/, '') + ` · ⚠️ post failed ${prettyTime(now)}: ${why}` : l);
          await gh.updateIssue(issue.number, { body: lines.join('\n') });
          throw e;
        }
        note = `✅ [posted ${prettyTime(now)}](${res.url})${stamp}`;
        log(`Posted #${it.n}: ${res.url}`);
      }
      const fresh = await gh.getIssue(issue.number); // re-read in case boxes were ticked meanwhile
      issue.body = markPosted(restoreImages(fresh.body), it.n, note, { dryRun: cfg.dryRun });
      await gh.updateIssue(issue.number, { body: issue.body });
    }
    }
  }

  try { await refreshPanel(batches, box, now); } catch (e) { log(`Queue panel not updated: ${e.message}`); }

  // Close batches that are done: old enough to have been reviewed, nothing approved left.
  // Never in practice mode, so practice runs can't use up a batch. Off by default since Dec 18 (her call):
  // batches stay open so she can go back and tick older images whenever she likes.
  if (cfg.dryRun || !cfg.closeBatches) return;
  for (const b of batches) {
    const age = (now - Date.parse(b.created_at)) / 36e5;
    const waiting = parseBatch(b.body).some(it => it.approved && !it.posted);
    if (age >= cfg.batchLifeHours && !waiting) { await gh.updateIssue(b.number, { state: 'closed', state_reason: 'completed' }); log(`Closed batch #${b.number}.`); }
  }
}

async function preview(n = 6) {
  for (let i = 0; i < n; i++) { const p = roll({ level: (i % 3) + 1 }); log(`\nLevel ${p.level} · ${p.recipe} · ${p.finish} · ${p.ar}\n${p.prompt}`); }
}

export async function main(mode = 'tick', now = new Date()) {
  if (cfg.paused && mode === 'tick') { log('Paused (PAUSED=true). Nothing to do.'); return; }
  if (mode === 'preview') return preview();
  if (mode === 'generate') { await generate(now); return; }
  if (mode === 'post') { await post(now, { force: true }); return; }
  if (mode === 'replies') { await makeReplyIdeas(now, log); return; }
  // tick: post first (quick), then make the batch if it's due.
  let failed = null;
  try { await post(now); } catch (e) { failed = e; console.error(e.message); }
  if (!has(['OPENAI_API_KEY'])) log('Waiting for the OpenAI key to be added. No batch yet.');
  else if (await batchDueToday(now)) await generate(now);
  // Daily reply ideas (drafts she posts by hand). Never allowed to break posting.
  if (has(['OPENAI_API_KEY'])) {
    try { if (await repliesDue(now)) await makeReplyIdeas(now, log); }
    catch (e) { log(`Reply ideas skipped today: ${e.message}`); }
  }
  if (failed) throw failed;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv[2] || 'tick').catch(e => { console.error(`\n✗ ${e.message}`); process.exit(1); });
}
