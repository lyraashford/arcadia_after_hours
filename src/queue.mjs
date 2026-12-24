// Writing and reading the batch issue. The issue body is the queue:
// a ticked box means approved, a ✅ on the line means it's been posted.

import { LEVEL_NAMES } from './style.mjs';

const MARK = '<!-- arcadia-batch v1';
const ITEM_RE = /^- \[([ xX])\] \*\*#(\d{2})\*\*(.*)$/;

export function formatBatch({ tag, date, owner, items, gen }) {
  const lines = [
    `${MARK} tag:${tag} -->`,
    `**Today's batch, ${date}.**${owner ? ` @${owner}` : ''}`,
    '',
    'Tick the ones you want posted. Unticked ones are skipped and never go up.',
    'To change a caption, edit this issue and rewrite the `>` line under the picture before it posts.',
    'Approved images go out one per scheduled hour, oldest batch first, matching the level to the time of day when it can.',
    ...(gen ? ['', `Rolled with the generator as last changed ${gen.when}: [${gen.message.replace(/[\[\]]/g, '')}](${gen.url})`] : []),
    '',
    '---',
    '',
  ];
  for (const it of items) {
    lines.push(`- [ ] **#${it.n}** · Level ${it.level} (${LEVEL_NAMES[it.level]}) · ${it.recipe} · ${it.finish} · ${it.ar}`);
    lines.push(`  ![#${it.n}](${it.url})`);
    lines.push(`  > ${it.caption} ${it.tags.join(' ')}`);
    lines.push('');
  }
  lines.push('<details><summary>Prompts</summary>', '');
  for (const it of items) lines.push(`**#${it.n}.** ${it.prompt}${it.who ? ` _(Whose things: ${it.who}.)_` : ''}`, '');
  lines.push('</details>');
  return lines.join('\n');
}

export const isBatch = body => typeof body === 'string' && body.includes(MARK);
export const tagOf = body => (body.match(/tag:(\S+) -->/) || [])[1] || null;

// In practice mode a 🧪 counts as done; once practice mode is off, 🧪 images post for real.
export function parseBatch(body, { dryRun = false } = {}) {
  const done = dryRun ? /✅|🧪/ : /✅/;
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const items = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(ITEM_RE);
    if (!m) continue;
    const it = { line: i, n: m[2], approved: m[1] !== ' ', posted: done.test(m[3]), level: +((m[3].match(/Level (\d)/) || [])[1] || 0), caption: '', tags: [] };
    for (let k = i + 1; k < lines.length && !ITEM_RE.test(lines[k]) && !/^---|^<details>/.test(lines[k]); k++) {
      const q = lines[k].match(/^\s*>\s?(.*)$/);
      if (q) {
        const words = q[1].trim().split(/\s+/);
        const tags = []; while (words.length && words[words.length - 1].startsWith('#')) tags.unshift(words.pop());
        it.caption = words.join(' '); it.tags = tags; break;
      }
    }
    items.push(it);
  }
  return items;
}

// The numbers of the images whose prompt has Christmas in it, read from the issue's Prompts section.
// Same test as the captions: a plate rolled in the Christmas season with nothing Christmas in it doesn't count.
export function christmasNumbers(body) {
  const out = new Set();
  for (const m of body.matchAll(/^\*\*#(\d{2})\.\*\*(.*)$/gm)) if (/\bchristmas\b/i.test(m[2])) out.add(m[1]);
  return out;
}

export function markPosted(body, n, note, { dryRun = false } = {}) {
  const done = dryRun ? /✅|🧪/ : /✅/;
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(ITEM_RE);
    if (m && m[2] === n && !done.test(m[3])) { lines[i] = lines[i].replace(/ · (🧪|⚠️).*$/, '') + ` · ${note}`; break; }
  }
  return lines.join('\n');
}

// If an image line lost its leading "!" (some outside editors strip it), put it back
// so the picture shows in the issue again instead of a plain link.
export function restoreImages(body) {
  return body.replace(/^(\s*)\[#(\d{2})\]\((https:\/\/github\.com\/[^)\s]+\/releases\/download\/[^)\s]+)\)\s*$/gm, '$1![#$2]($3)');
}
