// Rolls prompts by driving the real prompt generator page headlessly, so the bot
// writes exactly what the generator writes. To update the bot after a generator
// change, replace generator/generator.html with the new page.

import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { localParts } from './config.mjs';

let dom = null;

function doc() {
  if (dom) return dom.window.document;
  const html = fs.readFileSync(new URL('../generator/generator.html', import.meta.url), 'utf8');
  const vc = new VirtualConsole(); // keep the page's own console quiet
  dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://localhost/', pretendToBeVisual: true, virtualConsole: vc });
  return dom.window.document;
}

// Season (her rules, Dec 17): mostly the real season for today's date in the Northern
// Hemisphere (about 4 in 5), otherwise another season. Victorian Christmas only Dec 1–25,
// about 1 in 4 at Level 1 and 1 in 10 at Levels 2–3.
export function seasonFor(date = new Date(), level = 1) {
  const { m, d } = localParts(date);
  if (m === 12 && d <= 25 && Math.random() < (level === 1 ? 0.25 : 0.1)) return 'xmas';
  const cur = m === 12 || m <= 2 ? 'winter' : m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'autumn';
  if (Math.random() < 0.8) return cur;
  const others = ['spring', 'summer', 'autumn', 'winter'].filter(x => x !== cur);
  return others[Math.floor(Math.random() * others.length)];
}

// The generator's botanical specimen list, read from its source (it isn't exposed on the page).
let specs = null;
function specimens() {
  if (specs) return specs;
  const html = fs.readFileSync(new URL('../generator/generator.html', import.meta.url), 'utf8');
  specs = [...html.matchAll(/\{l:'[^']*',c:'(?:[^'\\]|\\.)*',g:\[([^\]]*)\],t:'((?:[^'\\]|\\.)*)'\}/g)]
    .map(m => ({ g: m[1].replace(/'/g, '').split(','), t: m[2].replace(/\\'/g, "'") }));
  return specs;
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
    const out = { prompt: d.getElementById('prompt').textContent.trim(), season: sea, level: lv, recipe: meta[1], finish: meta[2], ar: meta[3],
      // Whose things they are (Level 2): shown on the page and used for titles, never sent to the image model.
      who: d.getElementById('whose')?.dataset.who || '',
      // What the person is doing (Levels 1 and 3), and whether a Level 2 has anyone's things in it: 'yes', 'no' or '' when it doesn't apply.
      pose: d.getElementById('prompt').dataset.pose || '', things: d.getElementById('prompt').dataset.things || '',
      // What an Art Nouveau panel or a botanical plate is of ('Garden snail', a specimen); '' for everything else.
      subject: d.getElementById('prompt').dataset.subject || '',
      // The setting picked in the page's own menu ('' for plates and panels, which have none).
      place: d.getElementById('set')?.disabled ? '' : d.getElementById('set')?.selectedOptions[0]?.value && d.getElementById('set').selectedOptions[0].textContent.trim() || '' };
    if (level && lv !== level) continue;
    // Botanical plates: note the specimen's groups (apo, hedge, wood, glass) from the generator's list.
    if (out.finish === 'Botanical plate') {
      const sp = specimens().find(x => out.prompt.includes(x.t));
      out.groups = sp ? [...sp.g] : [];
    }
    last = out;
    if (d.querySelector('#notes li.warn')) continue;
    return out;
  }
  if (last) return last;
  throw new Error(`Couldn't roll a Level ${level} prompt`);
}
