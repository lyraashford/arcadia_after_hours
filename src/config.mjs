// Settings come from settings.txt in the repo root (easy to edit on github.com).
// A GitHub Actions repo variable with the same name overrides the file.

import fs from 'node:fs';

function readSettings() {
  try {
    const txt = fs.readFileSync(new URL('../settings.txt', import.meta.url), 'utf8');
    const out = {};
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) out[m[1]] = m[2];
    }
    return out;
  } catch { return {}; }
}
const FILE = readSettings();

const v = (k, d) => (process.env[k] ?? '').trim() || (FILE[k] ?? '').trim() || d;

// "7-17" → [7..17], "23-6" wraps past midnight, "8,12,20" and "0-23" work too.
export function parseHours(s) {
  const out = new Set();
  for (const part of String(s).split(',').map(x => x.trim()).filter(Boolean)) {
    const m = part.match(/^(\d{1,2})(?:-(\d{1,2}))?$/);
    if (!m) continue;
    const a = +m[1], b = m[2] != null ? +m[2] : a;
    for (let h = a, i = 0; i < 24; h = (h + 1) % 24, i++) { out.add(h); if (h === b) break; }
  }
  return [...out].filter(h => h >= 0 && h < 24).sort((x, y) => x - y);
}

export const cfg = {
  paused: v('PAUSED', 'false') === 'true',
  dryRun: v('DRY_RUN', 'false') === 'true',
  tz: v('TIMEZONE', 'America/New_York'),
  batchHour: +v('BATCH_HOUR', '7'),
  batchSize: Math.max(1, Math.min(60, +v('BATCH_SIZE', '18'))),
  postHours: parseHours(v('POST_HOURS', '0,2,4,6,8,10,12,14,16,18,20,22')), // every 2 hours
  levelHours: {
    1: parseHours(v('LEVEL1_HOURS', '7-17')),
    2: parseHours(v('LEVEL2_HOURS', '18-22')),
    3: parseHours(v('LEVEL3_HOURS', '23-6')),
  },
  imageModel: v('IMAGE_MODEL', 'gpt-image-2.6-sunburst'),
  imageQuality: v('IMAGE_QUALITY', 'high'),
  captionModel: v('CAPTION_MODEL', 'gpt-6-luna'),
  captionStyle: v('CAPTION_STYLE', 'title'),
  ownPreview: v('OWN_PREVIEW', 'true') !== 'false',
  maxPlates: Math.max(0, parseInt(v('MAX_PLATES', '1'), 10) || 0),
  maxPanels: Math.max(0, parseInt(v('MAX_PANELS', '2'), 10) || 0),
  level2Things: Math.max(0, parseInt(v('LEVEL2_WITH_THINGS', '4'), 10) || 0),
  onePerson: v('ONE_OF_EACH_OWNER', 'true') !== 'false',
  onePlace: v('ONE_OF_EACH_SETTING', 'true') !== 'false',
  onePose: v('ONE_OF_EACH_POSE', 'true') !== 'false',
  maxLevel3: Math.max(0, parseInt(v('MAX_LEVEL3', '2'), 10) || 0),
  baseTag: v('BASE_HASHTAG', '#DrownedArcadia'),
  hashtags: v('HASHTAGS', 'on').toLowerCase(),
  concurrency: Math.max(1, +v('IMAGE_CONCURRENCY', '3')),
  // An unapproved batch stays open this long before it's closed.
  batchLifeHours: +v('BATCH_LIFE_HOURS', '22'),
  closeBatches: v('CLOSE_BATCHES', 'false') === 'true',
  christmasFirst: v('CHRISTMAS_FIRST', 'true') !== 'false',
  // Daily reply ideas (replies.mjs). 0 turns them off.
  replyIdeas: Math.max(0, Math.min(30, parseInt(v('REPLY_IDEAS', '15'), 10) || 0)),
  replyHour: +v('REPLY_HOUR', '9'),
  // Which days get a list ('Mon', 'Thu'...). 'daily' or nothing recognizable = every day.
  replyDays: (d => d.length ? d : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].filter(x => v('REPLY_DAYS', 'mon,thu').toLowerCase().split(/[\s,]+/).some(y => y.slice(0, 3) === x.toLowerCase()))),
  replyReads: Math.max(40, Math.min(200, parseInt(v('REPLY_READS', '60'), 10) || 60)),
};

export const secrets = {
  openai: process.env.OPENAI_API_KEY,
  xConsumerKey: process.env.X_API_KEY,
  xConsumerSecret: process.env.X_API_SECRET,
  xAccessToken: process.env.X_ACCESS_TOKEN,
  xAccessSecret: process.env.X_ACCESS_SECRET,
  github: process.env.GITHUB_TOKEN,
  repo: process.env.GITHUB_REPOSITORY,
  owner: process.env.GITHUB_REPOSITORY_OWNER,
};

// Local clock helpers in the configured time zone.
export function localParts(d = new Date(), tz = cfg.tz) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23', weekday: 'short',
  });
  const p = Object.fromEntries(f.formatToParts(d).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hour: +p.hour, weekday: p.weekday,
           date: `${p.year}-${p.month}-${p.day}` };
}

export function prettyTime(d = new Date(), tz = cfg.tz) {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
}

export function levelForHour(h) {
  for (const lv of [1, 2, 3]) if (cfg.levelHours[lv].includes(h)) return lv;
  return null;
}
