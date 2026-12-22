// One-time "Connect X": gets the bot a token with every permission it needs,
// including image uploads (media.write), which X's console token doesn't include.
//
// Triggered when the account owner comments "connect" on the 🔑 Connect X issue. It replies with
// a sign-in link, then watches the issue. After she approves on X, she lands back on
// the issue with a code in the address bar and pastes that address as a comment.
// X codes only live 30 seconds, so this checks every second and trades it at once.

import crypto from 'node:crypto';
import { secrets } from './config.mjs';
import * as gh from './github.mjs';
import { saveConnected, basicAuth } from './xauth.mjs';

const SCOPES = ['tweet.read', 'tweet.write', 'users.read', 'media.write', 'offline.access'];
const b64url = b => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const env = k => (process.env[k] || '').trim();

export function authorizeUrl({ clientId, redirect, state, challenge }) {
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, scope: SCOPES.join(' '), state, code_challenge: challenge, code_challenge_method: 'S256' });
  return `https://x.com/i/oauth2/authorize?${q.toString().replace(/\+/g, '%20')}`;
}

export function findCode(body, state) {
  const s = (body || '').match(/[?&]state=([^&\s)>\]]+)/), c = (body || '').match(/[?&]code=([^&\s)>\]]+)/);
  return s && c && decodeURIComponent(s[1]) === state ? decodeURIComponent(c[1]) : null;
}

export async function connect({ issue, owner, waitMs = 10 * 60_000, pollMs = 1000 } = {}) {
  const n = issue;
  const redirect = `https://github.com/${secrets.repo}/issues/${n}`;
  const state = b64url(crypto.randomBytes(12)), verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const url = authorizeUrl({ clientId: env('X_CLIENT_ID'), redirect, state, challenge });
  const started = Date.now();
  await gh.createComment(n, [
    `**[👉 Connect @DrownedArcadia to the bot](${url})**`,
    '',
    '1. Make sure you\'re signed in to X **as the bot account** in this browser, then open the link above.',
    '2. Click **Authorize app**. X sends you straight back to this page with a long address in the address bar.',
    '3. **Quickly** copy that whole address, paste it as a comment here, and post it. X\'s code expires 30 seconds after you approve, so don\'t stop to read anything in between.',
    '',
    `I'm watching for it for the next 10 minutes. If it times out, comment \`connect\` again for a fresh link.`,
  ].join('\n'));

  const seen = new Set();
  while (Date.now() - started < waitMs) {
    await sleep(pollMs);
    let comments = [];
    try { comments = await gh.listComments(n); } catch { continue; }
    for (const c of comments) {
      if (seen.has(c.id)) continue; seen.add(c.id);
      if (Date.parse(c.created_at) < started - 5000) continue;
      if (c.user?.login?.toLowerCase() !== String(owner).toLowerCase()) continue;
      const code = findCode(c.body, state);
      if (!code) continue;
      const r = await fetch('https://api.x.com/2/oauth2/token', {
        method: 'POST',
        headers: { Authorization: `Basic ${basicAuth()}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, grant_type: 'authorization_code', redirect_uri: redirect, code_verifier: verifier, client_id: env('X_CLIENT_ID') }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.refresh_token) {
        const why = `${r.status} ${j.error || ''} ${j.error_description || ''}`.trim();
        await gh.createComment(n, `⚠️ X didn't accept that code (${why}). ${/expired|invalid/i.test(why) ? 'It probably expired; the paste has to happen within 30 seconds of approving. ' : ''}Comment \`connect\` to get a fresh link and try again.`);
        return false;
      }
      await saveConnected(j.refresh_token, j.access_token, j.expires_in);
      let who = '';
      try { const me = await fetch('https://api.x.com/2/users/me', { headers: { Authorization: `Bearer ${j.access_token}` } }); who = (await me.json()).data?.username || ''; } catch {}
      const scopes = String(j.scope || '').split(/\s+/).filter(Boolean);
      const hasMedia = !scopes.length || scopes.some(s => s === 'media' || s.startsWith('media.'));
      await gh.createComment(n, `✅ Connected${who ? ` as @${who}` : ''}. ${hasMedia ? 'Image uploads are allowed now, so the next posting slot should post for real.' : `⚠️ X didn't grant upload permission (granted: ${scopes.join(', ')}).`} You can delete the comment with the long address; that code is used up.`);
      return true;
    }
  }
  await gh.createComment(n, 'Timed out waiting for the address. Comment `connect` to get a fresh link.');
  return false;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  connect({ issue: +process.env.ISSUE_NUMBER, owner: secrets.owner }).catch(async e => {
    console.error(e);
    try { await gh.createComment(+process.env.ISSUE_NUMBER, `⚠️ Connect failed: ${e.message}`); } catch {}
    process.exit(1);
  });
}
