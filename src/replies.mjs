// Daily reply ideas (Dec 20, her request: she hates scrolling X). Once a day the bot searches X for
// recent posts in her niche, picks a handful, drafts a reply to each, and opens a "💬 Reply ideas"
// issue. Each idea has a "Reply on X" link that opens X with the reply already typed under that
// post; she edits it if she likes and taps Reply herself.
//
// The bot never posts these. X's rules don't allow apps to auto-reply to people who mention a
// keyword, and AI-written replies posted by an app need X's prior approval. A person reading a
// draft and posting it by hand is just a person replying. Automated following isn't allowed
// either, so the weekly "worth following" list is for her to follow by hand.
//
// Cost: X bills about $0.005 per post read and $0.01 per user looked up. With the defaults
// (60 posts read, 15 authors looked up) that's about $0.45 a day.

import { cfg, localParts, prettyTime } from './config.mjs';
import * as gh from './github.mjs';
import { searchRecent, usersByIds } from './x.mjs';
import { draftReply } from './openai.mjs';

export const LABEL = 'arcadia-replies';
const TITLE = '💬 Reply ideas';

const BASE = ' has:images -is:retweet -is:reply -is:quote lang:en -from:DrownedArcadia -nft -giveaway -"for sale" -"link in bio" -commissions -cat -cats -kitten -kittens -kitty -feline';
export const TOPICS = [
  { id: 'academia', n: 'Dark & light academia', q: '("dark academia" OR "light academia" OR "old library" OR "antique books" OR "reading room")' },
  { id: 'victorian', n: 'Victorian & Pre-Raphaelite', q: '("Victorian painting" OR "Victorian art" OR "Pre-Raphaelite" OR Waterhouse OR Millais OR "Victorian era" OR "Victorian house")' },
  { id: 'botanical', n: 'Cottagecore & botanical', q: '("botanical illustration" OR "botanical art" OR "natural history illustration" OR cottagecore OR "cottage garden" OR herbarium)' },
  { id: 'haunted', n: 'Haunted & abandoned', q: '("haunted house" OR "abandoned house" OR "abandoned mansion" OR "liminal space" OR hauntology OR "gothic house" OR "ruined abbey")' },
];

const META = /<!-- reply-meta (\{[\s\S]*?\}) -->/;
const metaOf = body => { try { const m = String(body || '').match(META); return m ? JSON.parse(m[1]) : null; } catch { return null; } };

// Only the last two days (Dec 28): searching the whole week kept bringing back posts from earlier lists, so the lists ran short.
const FRESH_HOURS = 48;
// No cats (Dec 28). Three checks: the X search leaves out the words above, this catches what search misses
// (hashtags, emoji, the picture's description), and the drafting model skips any picture with a cat in it.
const CAT = /\b(cats?|kitt(?:y|ies|ens?)|felines?|caturday|tabby|tabbies|tomcats?|meow\w*)\b|#\w*(?:cats|kitten|kitty)\w*|#\w*cat\b|[\u{1F408}\u{1F431}\u{1F638}-\u{1F640}]/iu;
export const hasCat = t => CAT.test(`${t.text || ''}\n${t.imageAlt || ''}`);

// Engagement, but not the giant posts where a reply is reply #900 and nobody sees it.
export function score(t, now = new Date()) {
  const p = t.public_metrics || {};
  const likes = p.like_count || 0, eng = likes + 2 * (p.retweet_count || 0) + 3 * (p.reply_count || 0);
  const ageH = (now - Date.parse(t.created_at || now)) / 36e5;
  return Math.log1p(eng) - (likes > 5000 ? 3 : likes > 1500 ? 1 : 0) + (ageH < 36 ? 1 : ageH > 96 ? -1 : 0);
}

// Picks up to n posts, taking turns across topics by score, one post per author,
// nothing suggested in the past two weeks and no author suggested in the past three days.
export function choose(byTopic, n, { seenPosts = new Set(), recentAuthors = new Set(), now = new Date() } = {}) {
  const lists = TOPICS.map(tp => (byTopic[tp.id] || [])
    .filter(t => canReply(t) && !t.possibly_sensitive && t.text && !seenPosts.has(t.id) && !recentAuthors.has(t.author_id))
    .map(t => ({ ...t, topic: tp.n, s: score(t, now) }))
    .sort((a, b) => b.s - a.s));
  const out = [], authors = new Set(), ids = new Set();
  for (let round = 0; out.length < n && lists.some(l => l.length); round++) {
    for (const l of lists) {
      while (l.length) {
        const t = l.shift();
        if (authors.has(t.author_id) || ids.has(t.id)) continue;
        out.push(t); authors.add(t.author_id); ids.add(t.id); break;
      }
      if (out.length >= n) break;
    }
  }
  return out;
}

// Posts whose author limited who can reply (people they follow, people they mention, verified, subscribers) are
// left out: X won't let her reply there (Dec 24, her report). A post with no setting listed counts as open.
export const canReply = t => !t.reply_settings || String(t.reply_settings).toLowerCase() === 'everyone';

export const SHAPES = ['short', 'question', 'joke', 'wish', 'plain'];
export function shapeDeck(n) {
  const out = [];
  while (out.length < n) out.push(...SHAPES.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]));
  return out.slice(0, n);
}

export const intentUrl = (id, text) => `https://x.com/intent/tweet?in_reply_to=${id}&text=${encodeURIComponent(text)}`;
const k = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(n);
const ago = (iso, now) => { const h = Math.max(0, Math.round((now - Date.parse(iso)) / 36e5)); return h < 1 ? 'just now' : h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`; };
const quote = s => String(s).replace(/https:\/\/t\.co\/\S+/g, '').trim().slice(0, 300).split('\n').map(l => '> ' + l).join('\n');

export function formatIdeas(ideas, users, { date, now = new Date(), follow = [], meta = {} }) {
  const who = new Map(users.map(u => [u.id, u]));
  const lines = [
    `**${TITLE} for ${date}.** ${ideas.length} recent posts from your corner of X, each with a reply drafted in the Drowned Arcadia voice.`, '',
    `Open **Reply on X** while you're signed in to @DrownedArcadia: X opens with the reply already typed under that post. Change anything you like, then tap Reply. Skip any you don't love. Posts with limited replies are left out, but if X won't let you reply to one, its author probably limited replies later: just skip it. Nothing is ever posted for you. Ticking **Replied** is just for your own tracking.`, '',
  ];
  ideas.forEach((t, i) => {
    const u = who.get(t.author_id), handle = u ? u.username : 'i';
    const pm = t.public_metrics || {};
    lines.push('---', `### ${i + 1}. ${t.topic}`,
      `${u ? `**${u.name}** ([@${u.username}](https://x.com/${u.username}) · ${k(u.public_metrics?.followers_count || 0)} followers)` : 'Someone'} · ${ago(t.created_at, now)} · ❤ ${k(pm.like_count || 0)}`, '',
      quote(t.text), '');
    if (t.image) lines.push(`<img src="${t.image}" width="260">`, '');
    lines.push(`**Draft:** ${t.reply}`, '',
      `**[↩ Reply on X](${intentUrl(t.id, t.reply)})** · [Open the post](https://x.com/${handle}/status/${t.id})`, '',
      `- [ ] Replied`, '');
  });
  if (follow.length) {
    lines.push('---', `### 👥 Worth following this week`, '',
      `Accounts that kept turning up in your niche over the past week. Follow by hand if you like them (X doesn't allow bots to follow).`, '');
    for (const f of follow) lines.push(`- **${f.name}** ([@${f.username}](https://x.com/${f.username})) · ${k(f.public_metrics?.followers_count || 0)} followers · seen ${f.seen}×${f.description ? ` · ${f.description.replace(/\s+/g, ' ').slice(0, 110)}` : ''}`);
    lines.push('');
  }
  lines.push(`<!-- reply-meta ${JSON.stringify(meta)} -->`);
  return lines.join('\n');
}

async function recentIdeaIssues() {
  const items = await gh.listByLabel(LABEL, 'all');
  return items.filter(i => i.title.startsWith(TITLE));
}

export async function repliesDue(now = new Date()) {
  if (!cfg.replyIdeas) return false;
  const lp = localParts(now);
  if (!cfg.replyDays.includes(lp.weekday) || lp.hour < cfg.replyHour) return false;
  return !(await recentIdeaIssues()).some(i => i.title.includes(lp.date));
}

export async function makeReplyIdeas(now = new Date(), log = console.log) {
  const lp = localParts(now), n = cfg.replyIdeas;
  const past = await recentIdeaIssues();
  const metas = past.map(i => ({ i, m: metaOf(i.body) })).filter(x => x.m);
  const seenPosts = new Set(metas.filter(x => now - Date.parse(x.i.created_at) < 14 * 864e5).flatMap(x => x.m.picked || []));
  const recentAuthors = new Set(metas.filter(x => now - Date.parse(x.i.created_at) < 7 * 864e5).flatMap(x => x.m.pickedAuthors || []));

  const per = Math.max(10, Math.floor(cfg.replyReads / TOPICS.length)), byTopic = {};
  for (const tp of TOPICS) {
    try { const got = await searchRecent(tp.q + BASE, per, FRESH_HOURS); byTopic[tp.id] = got.filter(t => !hasCat(t)); log(`  ${tp.n}: ${byTopic[tp.id].length} posts`); }
    catch (e) { byTopic[tp.id] = []; log(`  ${tp.n}: search failed (${e.message})`); }
  }
  const all = Object.values(byTopic).flat(); // cats already gone, so they don't count toward the follow list either
  const locked = all.filter(t => !canReply(t)).length;
  if (locked) log(`  left out ${locked} post${locked === 1 ? '' : 's'} with limited replies`);
  if (!all.length) throw new Error('X search returned nothing (check the X sign-in and API credits).');

  // Draft until there are n good ones; the model skips posts it shouldn't reply to.
  const pool = choose(byTopic, n + 10, { seenPosts, recentAuthors, now }), ideas = [], used = [];
  // Each reply gets a shape, dealt out so a day's replies don't all sound alike (Dec 20, her note).
  const shapes = shapeDeck(pool.length);
  for (const [idx, t] of pool.entries()) {
    if (ideas.length >= n) break;
    try {
      const d = await draftReply({ ...t, shape: shapes[idx] }, used);
      if (d.reply) { ideas.push({ ...t, reply: d.reply }); used.push(d.reply); }
      else log(`  skipped ${t.id}: ${d.skip}`);
    } catch (e) { log(`  couldn't draft for ${t.id}: ${e.message}`); }
  }
  if (!ideas.length) throw new Error('No reply ideas could be drafted today.');
  let users = [];
  try { users = await usersByIds([...new Set(ideas.map(t => t.author_id))]); } catch (e) { log(`  author lookup failed (${e.message}); ideas posted without names`); }

  // Weekly follow list with the week's first list (Mondays, unless REPLY_DAYS says otherwise), from the authors that turned up most over the past week.
  const authorsSeen = {};
  for (const t of all) authorsSeen[t.author_id] = (authorsSeen[t.author_id] || 0) + 1;
  let follow = [];
  if (lp.weekday === cfg.replyDays[0]) {
    const tally = { ...authorsSeen };
    for (const x of metas) if (now - Date.parse(x.i.created_at) < 7 * 864e5) for (const [a, c] of Object.entries(x.m.authors || {})) tally[a] = (tally[a] || 0) + c;
    const top = Object.entries(tally).filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 10);
    try {
      const us = await usersByIds(top.map(([a]) => a));
      follow = top.map(([a, c]) => ({ ...(us.find(u => u.id === a) || {}), seen: c })).filter(f => f.username);
    } catch (e) { log(`  follow list skipped (${e.message})`); }
  }

  const meta = { date: lp.date, picked: ideas.map(t => t.id), pickedAuthors: [...new Set(ideas.map(t => t.author_id))], authors: authorsSeen };
  const body = formatIdeas(ideas, users, { date: prettyTime(now).replace(/,.*$/, ''), now, follow, meta });
  await gh.ensureLabelNamed(LABEL, 'b7c4a0', 'Reply ideas: drafts to post by hand');
  const issue = await gh.createIssueWithLabels(`${TITLE} · ${lp.date}`, body, [LABEL]);
  log(`Reply ideas: ${ideas.length} drafted (issue #${issue.number})${follow.length ? `, plus ${follow.length} accounts worth following` : ''}.`);

  // Ideas go stale fast: close the ones from three or more days ago.
  for (const i of past) if (i.state === 'open' && now - Date.parse(i.created_at) >= 3 * 864e5) {
    try { await gh.updateIssue(i.number, { state: 'closed', state_reason: 'completed' }); } catch {}
  }
  return issue;
}
