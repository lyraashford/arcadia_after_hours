// Rolls prompts by driving the real prompt generator page headlessly, so the bot
// writes exactly what the generator writes. To update the bot after a generator
// change, replace generator/generator.html with the new page.

import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { localParts } from './config.mjs';

let dom = null;

// Finishes the bot never uses. The early digital camera is still untested
// (its one try went Frutiger Aero), so it stays a hand-picked option.
const SKIP_FINISHES = ['Early digital camera'];

function doc() {
  if (dom) return dom.window.document;
  const html = fs.readFileSync(new URL('../generator/generator.html', import.meta.url), 'utf8');
  const vc = new VirtualConsole(); // keep the page's own console quiet
  dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://localhost/', pretendToBeVisual: true, virtualConsole: vc });
  return dom.window.document;
}

// Season that matches the real calendar. Most images get no season line at all,
// like the generator's own roll. Christmas runs Dec 1–25 only (her rule), and the
// abandoned-Christmas look (Levels 2–3) comes up less often than the cozy one.
export function seasonFor(date = new Date(), level = 1) {
  const { m, d } = localParts(date);
  const r = Math.random();
  if (m === 12 && d <= 25) {
    const xmas = level === 1 ? 0.25 : 0.1;
    return r < xmas ? 'xmas' : r < xmas + 0.15 ? 'winter' : 'none';
  }
  if (r >= 0.35) return 'none';
  if (m === 12 || m <= 2) return 'winter';
  if (m <= 5) return 'spring';
  if (m <= 8) return 'summer';
  return 'autumn';
}

function setSelect(d, id, value) {
  const el = d.getElementById(id);
  if (!el || ![...el.options].some(o => o.value === value)) return;
  el.value = value;
  el.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}

// level: 1, 2, 3 or null for any. Skips anything the generator's Notes box
// marks as a warning (bathing scenes, mismatches and so on).
export function roll({ level = null, season } = {}) {
  const d = doc();
  let last = null;
  for (let i = 0; i < 300; i++) {
    d.getElementById('rollAll').click();
    const sea = season ?? seasonFor(new Date(), level || 1);
    setSelect(d, 'season', sea);
    const meta = [...d.querySelectorAll('#meta span')].map(s => s.textContent.trim());
    const lv = +meta[0].replace(/\D/g, '');
    const out = { prompt: d.getElementById('prompt').textContent.trim(), season: sea, level: lv, recipe: meta[1], finish: meta[2], ar: meta[3] };
    if (level && lv !== level) continue;
    if (SKIP_FINISHES.includes(out.finish)) continue;
    last = out;
    if (d.querySelector('#notes li.warn')) continue;
    return out;
  }
  if (last) return last;
  throw new Error(`Couldn't roll a Level ${level} prompt`);
}
