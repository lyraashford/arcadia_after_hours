// "📥 My own images": a pinned, locked issue where Kelsey drops her own generations.
// Each comment of hers with an image is one post. Text in the comment becomes the
// caption (hashtags at the end are used as the tags); with no text, the bot writes a
// title and alt text itself. Her images jump the line: they take the next posting
// slot before any batch image. When one posts, the bot replies under the comment.

import { cfg, secrets, prettyTime } from './config.mjs';
import * as gh from './github.mjs';

export const INBOX_LABEL = 'arcadia-inbox';
const DONE_RE = /<!-- inbox-(done|dry|skip):(\d+)(?: at:(\S+))? -->/g;

export const INBOX_BODY = `**Drop your own images here and the bot posts them for you.**

- **One image per comment.** Attach it the usual way (the image button in the GitHub app, or drag it into the comment box on a computer).
- **Caption:** whatever you type in the comment becomes the caption. Put hashtags at the end if you want your own, for example \`Moss on the stair #DrownedArcadia #victorian\`. Leave the text empty and the bot writes a title, hashtags and alt text for you.
- **Notes that don't get posted:** put them under a line of just \`---\` (or start a line with \`Notes:\`). Everything below it, like the prompt you used, is saved in the archive with the image and never posted.
- **Your images jump the line:** each one takes the next posting slot, before the batch images.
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
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const cut = lines.findIndex(l => /^\s*(-{3,}|notes\s*:)/i.test(l));
  const top = cut >= 0 ? lines.slice(0, cut).join('\n') : body;
  const notes = cut >= 0 ? clean(lines.slice(cut).join('\n').replace(/^\s*(-{3,}|notes\s*:)/i, '')).trim() : '';
  const text = clean(top).replace(/\s+/g, ' ').trim();
  const words = text ? text.split(' ') : [];
  const tags = [];
  while (words.length && /^#\w+$/.test(words[words.length - 1])) tags.unshift(words.pop());
  return { caption: words.join(' '), tags, notes };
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

// Her oldest comment with an image that the bot hasn't dealt with yet.
export function nextOwn({ comments }) {
  const done = handled(comments, { dryRun: cfg.dryRun });
  for (const c of comments) {
    if (c.user?.login?.toLowerCase() !== String(secrets.owner || '').toLowerCase()) continue;
    if (done.has(String(c.id))) continue;
    const urls = imagesIn(c.body || '');
    if (!urls.length) continue;
    return { comment: c, url: urls[0], extra: urls.length - 1, ...captionOf(c.body || '') };
  }
  return null;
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
