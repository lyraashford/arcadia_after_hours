import { cfg, secrets } from './config.mjs';
import { CAPTION_STYLES } from './style.mjs';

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

// Reply ideas (replies.mjs): one short reply to someone else's post, which she reads, edits and
// posts by hand. Returns { reply } or { skip: reason }.
// Voice, third pass (Dec 30, her note: "a little stiff"): full, polite sentences read like a museum guest book. This is how people type to a friend.
const REPLY_RULES = `You draft replies that the owner of Drowned Arcadia, an art account of quiet, faded, slightly eerie Victorian images, will read and post by hand under other people's posts.

Voice: she's texting a friend who just sent her this picture. She's dry, a little weird, and easily delighted by one odd detail. She types fast and doesn't polish. Contractions always. Fragments are great. Starting with "ok but", "wait", "honestly", "no because", "oh" or nothing at all is fine, as long as today's replies don't keep starting the same way. Lowercase is fine about half the time. It should never sound like a guest book, a greeting card, a review or a brand.

Stiff, never like this → like this:
"I'd happily spend three hours wandering that exhibition too." → "three hours is the correct amount of time to spend in there"
"Such lovely little bellflowers." → "ok the tiny bellflowers got me"
"I love that bright red door against all the snow." → "that red door knows exactly what it's doing"
"Those arches are quietly haunting." → "I'd get so lost in there. on purpose"
"I'd gladly wander beneath those brick arches." → "nope. absolutely going in though"
"Do you know which library this was shot in?" → "wait where is this library"
Don't reuse these lines. They only show the difference.

You'll be told which shape to use for this reply. Shapes:
- short: a quick gut reaction, 2 to 8 words.
- question: ask the poster one genuine question about the post, the way you'd ask a friend.
- joke: one dry, affectionate joke about a detail.
- wish: what you'd do in or with this, blunt and specific.
- plain: say what got you about it, in the simplest words you have, one line.

Rules for every shape:
- Under 100 characters. Shorter is usually better.
- Pick one detail at most. Don't list several things.
- Leave off the period at the end.
- Never start with "The", "Such", "What a" or "I love". Never use the words makes, making, feel, feels, seem, seems, while, whole, frame, counterpoint, lovely, charming, gladly, happily, quietly, vivid, tender, tenderness, exquisite, stunning, gorgeous, evocative, delightful, "impossible not to", or a semicolon. Never use the pattern "X makes Y look/feel/seem like Z".
- No trying-too-hard internet slang either: no slay, vibes, obsessed, iconic, bestie, "it's giving", "main character".
- No hashtags, no links, no @mentions. No emoji, or at most one if it truly fits.
- Never mention Drowned Arcadia, your own art, AI, or ask them to follow, look at or buy anything.
- Only state facts that are in the post itself. If you're not sure who painted something or when, don't say.
- Never name a book, author, artist or place you can't read clearly in the post's text or picture. Small spine text is easy to misread, so leave it unnamed.
- Different from every reply already written today (listed below), in wording, rhythm and opening word.

First look over the whole picture and the text for a cat. If there is a cat or kitten anywhere, real, painted, drawn or a figurine, even small or in the background, skip the post.

Also skip the post if it is political, about a death, tragedy or illness, sexual or graphic, selling something, a giveaway or engagement bait, drama or an argument, not in English, off-topic for an art and aesthetics account, or if you can't say anything specific and true.

Answer only with JSON: {"reply": "..."} or {"skip": "short reason"}.`;

// The pattern she called out on Dec 20 ("X makes Y seem like Z", every reply opening with "The").
// Plus the guest-book words from Dec 30.
export const STALE = /^(the|such|what an?|i love)\b|\bmak(es|ing)\b|\bfeels?\b|\bseems?\b|;|\bwhile\b|\bwhole frame\b|\b(lovely|charming|gladly|happily|quietly|vivid|tender(ness)?|exquisite|stunning|gorgeous|evocative|delightful|impossible not to|slay|vibes?|obsessed|iconic|bestie|main character)\b|it's giving/i;

export async function draftReply(post, used = []) {
  const ask = `Shape for this reply: ${post.shape || 'plain'}\n\nAlready written today:\n${used.length ? used.map(r => '- ' + r).join('\n') : '(none yet)'}\n\nThe post (${post.topic}):\n${post.text}${post.imageAlt ? `\n\nIts image description: ${post.imageAlt}` : ''}`;
  const content = [{ type: 'input_text', text: ask }];
  if (post.image) content.push({ type: 'input_image', image_url: post.image });
  let raw;
  try { raw = textOf(await call('/responses', { model: cfg.captionModel, instructions: REPLY_RULES, input: [{ role: 'user', content }] }, 3)); }
  catch (e) {
    if (!post.image) throw e;
    raw = textOf(await call('/responses', { model: cfg.captionModel, instructions: REPLY_RULES, input: ask }, 3));
  }
  const m = raw.match(/\{[\s\S]*\}/);
  const j = m ? JSON.parse(m[0]) : {};
  if (j.skip || !j.reply) return { skip: String(j.skip || 'no reply') };
  let rr = String(j.reply);
  if (!post.retried && STALE.test(rr)) return draftReply({ ...post, retried: true }, used);
  const reply = rr.replace(/#\S+/g, '').replace(/https?:\/\/\S+/g, '').replace(/@\w+/g, '').replace(/\s+/g, ' ').trim().replace(/^["“]|["”]$/g, '').replace(/([^.])\.$/, '$1');
  return reply && reply.length <= 260 ? { reply } : { skip: 'too long' };
}

const norm = c => c.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

// Writes the caption and alt text. `used` is the batch's captions so far, so the
// model can avoid repeating itself; an exact repeat gets one retry.
export async function writePost(item, image, used = []) {
  const style = CAPTION_STYLES[cfg.captionStyle] ? cfg.captionStyle : 'title';
  const instructions = CAPTION_STYLES[style];
  const ask = `Level ${item.level}. Finish: ${item.finish}.\n\nAlready used:\n${used.length ? used.map(c => '- ' + c).join('\n') : '(none yet)'}\n\nImage prompt:\n${item.prompt}${item.who ? `\n\nWhose things these are (background for the title only; they aren't in the picture): ${item.who}` : ''}`;
  const content = [{ type: 'input_text', text: ask }];
  if (image) content.push({ type: 'input_image', image_url: `data:${image.type};base64,${image.buf.toString('base64')}` });
  const once = async () => {
    let raw = '';
    try {
      raw = textOf(await call('/responses', { model: cfg.captionModel, instructions, input: [{ role: 'user', content }] }, 3));
    } catch (e) {
      if (!image) throw e;
      console.warn(`Caption with image failed (${e.message}); trying text only.`);
      raw = textOf(await call('/responses', { model: cfg.captionModel, instructions, input: ask }, 3));
    }
    const m = raw.match(/\{[\s\S]*\}/);
    const j = m ? JSON.parse(m[0]) : {};
    const caption = style === 'none' ? '' : String(j.caption || '').replace(/#\S+/g, '').replace(/["“”]/g, '').replace(/\s+/g, ' ').trim().replace(/[.;:,]$/, '').slice(0, 120);
    const alt = String(j.alt || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
    return { caption, alt };
  };
  let out = await once();
  const seen = new Set(used.map(norm));
  if (out.caption && seen.has(norm(out.caption))) out = await once();
  if (style !== 'none' && !out.caption) throw new Error('Caption came back empty');
  return out;
}
