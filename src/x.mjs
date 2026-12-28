// Posting to X through the official API. New X apps sign in with OAuth 2.0 (see xauth.mjs);
// the older OAuth 1.0a tokens still work for apps that have them, until X retires them.
import crypto from 'node:crypto';
import { secrets } from './config.mjs';
import { usesOAuth2, accessToken } from './xauth.mjs';

const API = 'https://api.x.com/2';
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

export function oauthHeader(method, url, keys = secrets, fixed = {}) {
  const oauth = {
    oauth_consumer_key: keys.xConsumerKey,
    oauth_nonce: fixed.nonce || crypto.randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: fixed.timestamp || String(Math.floor(Date.now() / 1000)),
    oauth_token: keys.xAccessToken,
    oauth_version: '1.0',
  };
  const u = new URL(url);
  const params = [...u.searchParams.entries(), ...Object.entries(fixed.params || {}), ...Object.entries(oauth)]
    .map(([k, v]) => [enc(k), enc(v)])
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`).join('&');
  const base = [method.toUpperCase(), enc(u.origin + u.pathname), enc(params)].join('&');
  const signingKey = `${enc(keys.xConsumerSecret)}&${enc(keys.xAccessSecret)}`;
  oauth.oauth_signature = crypto.createHmac('sha1', signingKey).update(base).digest('base64');
  return 'OAuth ' + Object.keys(oauth).sort().map(k => `${enc(k)}="${enc(oauth[k])}"`).join(', ');
}

async function x(method, path, { json, form } = {}) {
  const url = API + path;
  const headers = { Authorization: usesOAuth2() ? `Bearer ${await accessToken()}` : oauthHeader(method, url) };
  let body;
  if (json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) body = form;
  const r = await fetch(url, { method, headers, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j.errors && !j.data)) {
    throw new Error(`X ${method} ${path} ${r.status}: ${JSON.stringify(j.errors || j.detail || j).slice(0, 400)}`);
  }
  return j;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Who the bot is signed in as (used for the practice-mode check).
export async function whoAmI() {
  const j = await x('GET', '/users/me');
  return j.data?.username || '';
}

export async function postImage({ text, buf, type, alt }) {
  const form = new FormData();
  form.append('media', new Blob([buf], { type }), type === 'image/png' ? 'image.png' : 'image.jpg');
  form.append('media_category', 'tweet_image');
  const up = await x('POST', '/media/upload', { form });
  const id = up.data.id;
  let info = up.data.processing_info;
  for (let i = 0; info && ['pending', 'in_progress'].includes(info.state) && i < 20; i++) {
    await sleep((info.check_after_secs || 2) * 1000);
    info = (await x('GET', `/media/upload?command=STATUS&media_id=${id}`)).data?.processing_info;
  }
  if (info && info.state === 'failed') throw new Error('X could not process the image');
  if (alt) {
    try { await x('POST', '/media/metadata', { json: { id, metadata: { alt_text: { text: alt.slice(0, 1000) } } } }); }
    catch (e) { console.warn(`Alt text skipped: ${e.message}`); }
  }
  const post = await x('POST', '/tweets', { json: { text, media: { media_ids: [id] } } });
  return { id: post.data.id, url: `https://x.com/i/status/${post.data.id}` };
}

// Reading, for the daily reply ideas (replies.mjs). X bills these per post and per user returned,
// so callers keep the numbers small.
// hours: only posts from the last so many hours (X keeps about a week).
export async function searchRecent(query, max = 15, hours = 0) {
  const q = new URLSearchParams({
    query, max_results: String(Math.max(10, Math.min(100, max))), sort_order: 'relevancy',
    'tweet.fields': 'created_at,public_metrics,author_id,possibly_sensitive,lang,attachments,reply_settings',
    expansions: 'attachments.media_keys', 'media.fields': 'url,preview_image_url,type,alt_text',
  });
  if (hours) q.set('start_time', new Date(Date.now() - hours * 36e5).toISOString().replace(/\.\d+Z$/, 'Z'));
  const j = await x('GET', `/tweets/search/recent?${q}`);
  const media = new Map((j.includes?.media || []).map(m => [m.media_key, m]));
  return (j.data || []).map(t => {
    const m = (t.attachments?.media_keys || []).map(k => media.get(k)).filter(Boolean)[0];
    return { ...t, image: m ? (m.url || m.preview_image_url || '') : '', imageAlt: m?.alt_text || '' };
  });
}

export async function usersByIds(ids) {
  if (!ids.length) return [];
  const q = new URLSearchParams({ ids: ids.slice(0, 100).join(','), 'user.fields': 'username,name,public_metrics,description' });
  return (await x('GET', `/users?${q}`)).data || [];
}

// Captions are kept well under 280 characters, hashtags included.
export function postText(caption, tags) {
  const tail = tags.filter(Boolean).join(' ');
  if (!caption) return tail;
  const room = 280 - tail.length - 2;
  const cap = caption.length > room ? caption.slice(0, room - 1).replace(/\s+\S*$/, '') + '…' : caption;
  return tail ? `${cap}\n\n${tail}` : cap;
}
