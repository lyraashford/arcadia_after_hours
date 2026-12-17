// "📥 My own images": a pinned, locked issue where Kelsey drops her own generations.
// Each comment of hers with an image is one post. Text in the comment becomes the
// caption (hashtags at the end are used as the tags); with no text, the bot writes a
// title and alt text itself. Her images jump the line: they take the next posting
// slot before any batch image. A line of just "Level 2" (or 1, 3) files the image under
// that level, so it waits for that level's hours. When one posts, the bot replies.
// The top of the issue shows a queue panel the bot refreshes every run.

import { cfg, secrets, prettyTime, levelForHour } from './config.mjs';
import { LEVEL_NAMES } from './style.mjs';
import * as gh from './github.mjs';

export const INBOX_LABEL = 'arcadia-inbox';
const DONE_RE = /<!-- inbox-(done|dry|skip):(\d+)(?: at:(\S+))? -->/g;
const PREVIEW_RE = /<!-- inbox-preview:(\d+) -->/;

export const INBOX_BODY = `**Drop your own images here and the bot posts them for you.**

- **One image per comment.** Attach it the usual way (the image button in the GitHub app, or drag it into the comment box on a computer).
- **Caption:** whatever you type in the comment becomes the caption. Put hashtags at the end if you want your own, for example \`Moss on the stair #DrownedArcadia #victorian\`. Your own caption posts as written, no preview needed.
- **No caption? You get a preview first.** Within the hour the bot replies under your comment with the title, hashtags and alt text it wrote. Nothing posts until you tick **Post it** in that reply. To change the title or hashtags first, edit the bot's reply and rewrite its \`>\` line (or add your own caption to your comment, which wins).
- **Notes that don't get posted:** put them under a line of just \`---\` (or start a line with \`Notes:\`). Everything below it, like the prompt you used, is saved in the archive with the image and never posted.
- **Your images jump the line:** each one takes the next posting slot, before the batch images.
- **Give it a level (optional):** add a line of just \`Level 1\`, \`Level 2\` or \`Level 3\` (\`level 3\`, \`L3\` and \`Level three\` work too), anywhere in the comment, above or below the \`---\`. It's the one line above the \`---\` that never gets posted: the bot removes it before posting, files the image under that level (it waits for that level's hours: Level 2 in the evening, Level 3 overnight) and uses that level's hashtags. With no level line, it takes the very next slot, whatever the time.
- **Example comment:**

  \`\`\`
  (your image)
  Moss on the stair
  Level 3
  ---
  The prompt I used, or any other notes
  \`\`\`

  This posts as "Moss on the stair" with the bot's hashtags, in a Level 3 hour. Everything below the \`---\` stays private.
- **When it's posted,** the bot replies under your comment with a ✅ and the link. To cancel one before then, delete your comment.

Only your comments count, and this issue is locked so nobody else can add to it. Leave it open and pinned. Like everything in this repo, comments here are public to anyone who finds the repo.`;

export async function ensureInbox() {
  const open = await gh.listByLabel(INBOX_LABEL, 'open');
  if (open.length) return open[0];
  await gh.ensureLabelNamed(INBOX_LABEL, 'b1b8a1', 'Your own images to post');
  const issue = await gh.createIssueWithLabels('📥 My own images', INBOX_BODY, [INBOX_LABEL]);
  try { await gh.lockIssue(issue.number); } catch (e) { console.warn(`Couldn't lock the inbox: ${e.message}`); }
  return issue;
}

export function imagesIn(body) {
  const urls = [];
  for (const m of body.matchAll(/!\[[^\]]*\]\((https:\/\/[^)\s]+)\)/g)) urls.push(m[1]);
  for (const m of body.matchAll(/<img[^>]*\ssrc="(https:\/\/[^"]+)"/g)) urls.push(m[1]);
  return urls;
}

// Her caption: the comment minus images and HTML. Trailing hashtags become the tags.
// Anything below a line of just --- (or a line starting "Notes:") is private notes:
// archived with the image, never posted.
const clean = t => t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/<[^>]+>/g, ' ');
export function captionOf(body) {
  let level = 0;
  // Forgiving: "Level 3", "level: 3", "LEVEL3", "L3", "Lvl 3", "Level three", "**Level 3**", "Level 3." all work,
  // as long as nothing else but the image is on its line. A level typed right after the image code still counts.
  const lines = body.replace(/\r\n/g, '\n').split('\n').map(l => {
    const pic = (l.match(/!\[[^\]]*\]\([^)]*\)|<img[^>]*>/g) || []).join(' ');
    const m = clean(l).match(/^[\s*_>#-]*(?:level|lvl|lv|l)\s*[:#.\-]?\s*([123]|one|two|three)\s*[.!*_]*\s*$/i);
    if (m && !level) { level = { one: 1, two: 2, three: 3 }[m[1].toLowerCase()] || +m[1]; return pic || null; }
    return l;
  }).filter(l => l !== null);
  body = lines.join('\n');
  const cut = lines.findIndex(l => /^\s*(-{3,}|notes\s*:)/i.test(l));
  const top = cut >= 0 ? lines.slice(0, cut).join('\n') : body;
  const notes = cut >= 0 ? clean(lines.slice(cut).join('\n').replace(/^\s*(-{3,}|notes\s*:)/i, '')).trim() : '';
  const text = clean(top).replace(/\s+/g, ' ').trim();
  const words = text ? text.split(' ') : [];
  const tags = [];
  while (words.length && /^#\w+$/.test(words[words.length - 1])) tags.unshift(words.pop());
  return { caption: words.join(' '), tags, notes, level };
}

// What the bot has already handled, from its own replies.
export function handled(comments, { dryRun }) {
  const done = new Map();
  for (const c of comments) for (const m of (c.body || '').matchAll(DONE_RE)) {
    const kind = m[1];
    if (kind === 'dry' && !dryRun) continue; // practice runs don't count once live
    done.set(m[2], { kind, at: m[3] ? Date.parse(m[3]) : 0 });
  }
  return done;
}

export function lastInboxPostAt(comments) {
  let last = 0;
  for (const c of comments) for (const m of (c.body || '').matchAll(DONE_RE)) if (m[3]) last = Math.max(last, Date.parse(m[3]) || 0);
  return last;
}

export async function loadInbox() {
  const issue = await ensureInbox();
  const comments = await gh.listComments(issue.number);
  return { issue, comments };
}

// The bot's preview replies, by her comment id. The > line is read fresh every run,
// so whatever she edits it to is what posts. The checkbox is her OK.
export function previewsOf(comments) {
  const out = new Map();
  for (const c of comments) {
    const m = (c.body || '').match(PREVIEW_RE);
    if (!m) continue;
    const body = c.body.replace(/\r\n/g, '\n');
    const q = (body.match(/^>\s?(.*)$/m) || [])[1] || '';
    const words = q.trim().split(/\s+/).filter(Boolean), tags = [];
    while (words.length && /^#\w+$/.test(words[words.length - 1])) tags.unshift(words.pop());
    const alt = ((body.match(/<summary>Alt text<\/summary>\s*([\s\S]*?)\s*<\/details>/) || [])[1] || '').trim().replace(/^\(none\)$/, '');
    out.set(m[1], { comment: c, caption: words.join(' '), tags, alt, approved: /^- \[[xX]\] \*\*Post it/m.test(body) });
  }
  return out;
}

export function previewBody(id, { caption, tags, alt, level }) {
  return [`📝 **Preview for your image above**${level ? ` · Level ${level}` : ' · no level (next slot, whatever the time)'}`, '',
    `> ${[caption, ...tags].filter(Boolean).join(' ')}`, '',
    '- [ ] **Post it.** Tick this when it looks right. Nothing posts until you do.', '',
    'To change the title or hashtags, edit this comment and rewrite the `>` line above. To start over, add your own caption to your comment instead.', '',
    '<details><summary>Alt text</summary>', '', alt || '(none)', '', '</details>', '',
    `<!-- inbox-preview:${id} -->`].join('\n');
}

// Her comments with an image that the bot hasn't dealt with yet, oldest first.
// ready: her own caption, or a preview she has ticked (or previews switched off).
export function pendingOwn({ comments }) {
  const done = handled(comments, { dryRun: cfg.dryRun }), pv = previewsOf(comments), out = [];
  for (const c of comments) {
    if (c.user?.login?.toLowerCase() !== String(secrets.owner || '').toLowerCase()) continue;
    if (done.has(String(c.id))) continue;
    const urls = imagesIn(c.body || '');
    if (!urls.length) continue;
    const cap = captionOf(c.body || ''), preview = pv.get(String(c.id)) || null;
    const ready = !!cap.caption || !cfg.ownPreview || !!(preview && preview.approved);
    out.push({ comment: c, url: urls[0], extra: urls.length - 1, ...cap, preview: cap.caption ? null : preview, ready });
  }
  return out;
}

// Her oldest waiting image. With a level, only images of that level or with no level;
// with null, any of them.
export function nextOwn(box, want = null) {
  return pendingOwn(box).find(o => o.ready && (want == null || !o.level || o.level === want)) || null;
}

// ---------- The queue panel at the top of this issue ----------
const PANEL_START = '<!-- queue-panel -->', PANEL_END = '<!-- /queue-panel -->';
export function perDay() {
  const n = { 1: 0, 2: 0, 3: 0 };
  for (const h of cfg.postHours) { const lv = levelForHour(h); if (lv) n[lv]++; }
  return n;
}
const days = (x, d) => !d ? '—' : x === 0 ? '**empty**' : x / d < 1 ? `**under a day**` : `about ${(Math.round(x / d * 2) / 2).toString().replace(/\.0$/, '')} day${x / d >= 1.25 ? 's' : ''}`;
export function panel({ batch, own, mix, gen, now, waitingOk = 0 }) {
  const d = perDay(), free = own[0] || 0;
  const rows = [1, 2, 3].map(lv => `| Level ${lv} · ${LEVEL_NAMES[lv]} | ${batch[lv]} | ${own[lv] || 0} | ${d[lv]} | ${days(batch[lv] + (own[lv] || 0), d[lv])} |`);
  const mixTxt = mix ? [1, 2, 3].map(lv => `${mix[lv] || 0} Level ${lv}`).join(', ') : '';
  const notes = [
    free ? `Plus ${free} of your images with no level, which take the very next slot whatever the time.` : null,
    waitingOk ? `📝 ${waitingOk} of your image${waitingOk === 1 ? '' : 's'} waiting for you to tick **Post it** on the preview (not counted above).` : null,
    `When a level runs out, its hours borrow from the other levels.${mixTxt ? ` Each morning's batch makes ${mixTxt}, before your review.` : ''}`,
    gen ? `Generator: last changed ${prettyTime(new Date(gen.date))}, [${gen.message.replace(/[\[\]]/g, '')}](${gen.url})` : null,
  ].filter(Boolean);
  return [PANEL_START, `### 📊 Queue, as of ${prettyTime(now)}`, '',
    '| Level | Approved batch images | Your images | Posts a day | Lasts |', '|---|---|---|---|---|', ...rows, '',
    ...notes.flatMap(n => [n, '']),
    '_The bot refreshes this every hour. Everything below is the instructions._', PANEL_END, '', '---', ''].join('\n');
}
export function withPanel(body, p) {
  const b = body || INBOX_BODY;
  const i = b.indexOf(PANEL_START), j = b.indexOf(PANEL_END);
  let rest = i >= 0 && j > i ? b.slice(j + PANEL_END.length).replace(/^\s*---\s*/, '') : b;
  rest = INBOX_BODY; // the instructions are the bot's: always the current version
  return p + '\n' + rest.trimStart();
}

export async function download(url) {
  for (const auth of [false, true]) {
    const r = await fetch(url, { redirect: 'follow', headers: auth ? { Authorization: `Bearer ${secrets.github}` } : {} });
    if (!r.ok) continue;
    const type = (r.headers.get('content-type') || '').split(';')[0];
    const buf = Buffer.from(await r.arrayBuffer());
    const sniff = buf[0] === 0x89 ? 'image/png' : buf[0] === 0xff ? 'image/jpeg' : buf.slice(0, 4).toString() === 'RIFF' ? 'image/webp' : buf.slice(0, 3).toString() === 'GIF' ? 'image/gif' : '';
    const t = sniff || type;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(t)) throw new Error(`That attachment isn't a JPG, PNG, WebP or GIF image (${t || 'unknown type'})`);
    if (buf.length > 5 * 1024 * 1024) throw new Error(`That image is ${(buf.length / 1048576).toFixed(1)} MB; X takes images up to 5 MB`);
    return { buf, type: t };
  }
  throw new Error("Couldn't download the image from the comment");
}

export const replyDone = (id, url, text, now) => `✅ Posted ${prettyTime(now)}: ${url}\n\n> ${text.replace(/\n+/g, ' ')}\n\n<!-- inbox-done:${id} at:${now.toISOString()} -->`;
export const replyDry = (id, text, check, now) => `🧪 Practice run ${prettyTime(now)}${check}. Once practice mode is off, this one posts for real.\n\n> ${text.replace(/\n+/g, ' ')}\n\n<!-- inbox-dry:${id} at:${now.toISOString()} -->`;
export const replySkip = (id, why) => `⚠️ Skipped this one: ${why}. Post it again in a new comment once it's fixed.\n\n<!-- inbox-skip:${id} -->`;
