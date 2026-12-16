// Rolls prompts by driving the real prompt generator page headlessly, so the bot
// writes exactly what the generator writes. To update the bot after a generator
// change, replace generator/generator.html with the new page.

import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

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

// Season that matches the real calendar: Christmas in December, frost in winter,
// and so on. Most images get no season line at all, like the generator's own roll.
export function seasonFor(date = new Date()) {
  const m = date.getMonth() + 1, d = date.getDate(), r = Math.random();
  if ((m === 12) || (m === 1 && d <= 6)) return r < 0.5 ? 'xmas' : r < 0.65 ? 'winter' : 'none';
  if (r >= 0.35) return 'none';
  if (m <= 2) return 'winter';
  if (m <= 5) return 'spring';
  if (m <= 8) return 'summer';
  if (m <= 11) return 'autumn';
  return 'winter';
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
    setSelect(d, 'season', season ?? seasonFor());
    const meta = [...d.querySelectorAll('#meta span')].map(s => s.textContent.trim());
    const lv = +meta[0].replace(/\D/g, '');
    const out = { prompt: d.getElementById('prompt').textContent.trim(), level: lv, recipe: meta[1], finish: meta[2], ar: meta[3] };
    if (level && lv !== level) continue;
    if (SKIP_FINISHES.includes(out.finish)) continue;
    last = out;
    if (d.querySelector('#notes li.warn')) continue;
    return out;
  }
  if (last) return last;
  throw new Error(`Couldn't roll a Level ${level} prompt`);
}
