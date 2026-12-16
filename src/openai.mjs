import { cfg, secrets } from './config.mjs';
import { CAPTION_INSTRUCTIONS, TAGS } from './style.mjs';

const API = 'https://api.openai.com/v1';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function call(path, body, tries = 5) {
  for (let i = 0; ; i++) {
    const r = await fetch(API + path, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secrets.openai}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    const err = new Error(`OpenAI ${path} ${r.status}: ${j.error?.message || r.statusText}`);
    err.status = r.status; err.code = j.error?.code || ''; err.type = j.error?.type || '';
    const retryable = r.status === 429 || r.status >= 500;
    if (!retryable || i >= tries - 1 || /insufficient_quota|billing/.test(err.code + err.type)) throw err;
    const wait = (+r.headers.get('retry-after') || 0) * 1000 || Math.min(60000, 4000 * 2 ** i);
    await sleep(wait);
  }
}

// Exact size for each of the generator's aspect ratios, plus a standard fallback.
const SIZES = {
  '1:1': ['1024x1024', '1024x1024'],
  '2:3': ['1024x1536', '1024x1536'],
  '3:2': ['1536x1024', '1536x1024'],
  '4:3': ['1536x1152', '1536x1024'],
  '16:9': ['1536x864', '1536x1024'],
  '9:16': ['864x1536', '1024x1536'],
};

export const isRefusal = e => e && e.status === 400 && /moderation|safety|content_policy|rejected/i.test(`${e.code} ${e.message}`);

export async function makeImage(prompt, ar) {
  const [exact, std] = SIZES[ar] || ['1024x1536', '1024x1536'];
  const attempts = [
    { size: exact, quality: cfg.imageQuality, output_format: 'jpeg' },
    { size: std, quality: cfg.imageQuality, output_format: 'jpeg' },
    { size: std },
  ];
  let lastErr;
  for (const extra of attempts) {
    try {
      const j = await call('/images/generations', { model: cfg.imageModel, prompt, n: 1, ...extra });
      const b64 = j.data?.[0]?.b64_json;
      if (!b64) throw new Error('OpenAI returned no image');
      const buf = Buffer.from(b64, 'base64');
      const png = buf[0] === 0x89 && buf[1] === 0x50;
      return { buf, ext: png ? 'png' : 'jpg', type: png ? 'image/png' : 'image/jpeg', size: extra.size };
    } catch (e) {
      lastErr = e;
      if (isRefusal(e) || e.status !== 400) throw e; // only parameter problems get a simpler retry
    }
  }
  throw lastErr;
}

function textOf(j) {
  if (typeof j.output_text === 'string') return j.output_text;
  return (j.output || []).flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('');
}

// Fallback caption: the scene's own name from the prompt ("An old apple orchard").
export function plainCaption(prompt) {
  const s = prompt.split(/(?<=\.)\s+/)[1] || '';
  return (s.split(':')[0] || s).replace(/\.$/, '').slice(0, 90);
}

export async function writePost(item, image) {
  const tags = TAGS[item.level] || TAGS[1];
  const ask = `Level ${item.level}. Pick the tag from: ${tags.join(' ')}\n\nImage prompt:\n${item.prompt}`;
  const content = [{ type: 'input_text', text: ask }];
  if (image) content.push({ type: 'input_image', image_url: `data:${image.type};base64,${image.buf.toString('base64')}` });
  let raw = '';
  try {
    raw = textOf(await call('/responses', { model: cfg.captionModel, instructions: CAPTION_INSTRUCTIONS, input: [{ role: 'user', content }] }, 3));
  } catch (e) {
    if (!image) throw e;
    console.warn(`Caption with image failed (${e.message}); trying text only.`);
    raw = textOf(await call('/responses', { model: cfg.captionModel, instructions: CAPTION_INSTRUCTIONS, input: ask }, 3));
  }
  const m = raw.match(/\{[\s\S]*\}/);
  const j = m ? JSON.parse(m[0]) : {};
  const caption = String(j.caption || '').replace(/#\S+/g, '').replace(/["“”]/g, '').replace(/\s+/g, ' ').trim().replace(/\.$/, '').slice(0, 120);
  const tag = tags.includes(j.tag) ? j.tag : tags[0];
  const alt = String(j.alt || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  if (!caption) throw new Error('Caption came back empty');
  return { caption, tag, alt };
}
