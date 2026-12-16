// X sign-in with OAuth 2.0 (what new X apps get). Access tokens last 2 hours, so every
// run swaps the refresh token for a fresh one. X may hand back a new refresh token each
// time, and the old one stops working, so the newest is saved (encrypted with a key
// derived from X_CLIENT_SECRET) on a private draft release in the repo.
import crypto from 'node:crypto';
import * as gh from './github.mjs';

const env = k => (process.env[k] || '').trim();
export const usesOAuth2 = () => !!(env('X_CLIENT_ID') && env('X_CLIENT_SECRET') && (env('X_REFRESH_TOKEN') || process.env.X_ALLOW_NO_SEED));

const key = () => crypto.createHash('sha256').update('arcadia-x-auth|' + env('X_CLIENT_SECRET')).digest();
const hash = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

function seal(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]);
}
function open(buf) {
  const d = crypto.createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
}

let cached = null;

export async function accessToken() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const seed = env('X_REFRESH_TOKEN'), seedHash = hash(seed);
  let state = null;
  try { const b = await gh.readState(); if (b) state = open(b); } catch (e) { console.warn(`Saved X sign-in unreadable (${e.message}); using X_REFRESH_TOKEN.`); }
  // A new X_REFRESH_TOKEN secret (one you just generated) always wins over the saved one.
  const refresh = state && state.seedHash === seedHash ? state.refresh : seed;

  const basic = Buffer.from(`${env('X_CLIENT_ID')}:${env('X_CLIENT_SECRET')}`).toString('base64');
  const r = await fetch('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: env('X_CLIENT_ID') }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    throw new Error(`X sign-in failed (${r.status} ${j.error || ''} ${j.error_description || ''}). Generate a new token on console.x.com with "Include refresh token" ticked, and put the Refresh Token in the X_REFRESH_TOKEN secret.`.replace(/\s+/g, ' '));
  }
  // Save before using it: if X rotated the refresh token, the old one is already dead.
  await gh.writeState(seal({ seedHash, refresh: j.refresh_token || refresh, at: new Date().toISOString() }));
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 7200) * 1000 };
  return cached.token;
}
export function _forget() { cached = null; } // for tests

// Saves a refresh token that came from the connect flow, so it takes over from the
// X_REFRESH_TOKEN secret (until that secret is changed to something new).
export async function saveConnected(refreshToken, accessTok, expiresIn) {
  await gh.writeState(seal({ seedHash: hash(env('X_REFRESH_TOKEN')), refresh: refreshToken, at: new Date().toISOString(), via: 'connect' }));
  cached = { token: accessTok, exp: Date.now() + (expiresIn || 7200) * 1000 };
}
export const basicAuth = () => Buffer.from(`${env('X_CLIENT_ID')}:${env('X_CLIENT_SECRET')}`).toString('base64');
