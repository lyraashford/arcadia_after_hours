// The approval queue lives in this repo: a GitHub issue per batch (tick to approve)
// and a release per batch holding the images, so the git history stays tiny.
import { secrets } from './config.mjs';

const API = 'https://api.github.com';
export const LABEL = 'arcadia-batch';

async function gh(path, { method = 'GET', json, raw, headers = {}, base = API } = {}) {
  const r = await fetch(path.startsWith('http') ? path : base + path, {
    method,
    headers: {
      Authorization: `Bearer ${secrets.github}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: json ? JSON.stringify(json) : raw,
  });
  if (r.status === 204) return null;
  if (headers.Accept === 'application/octet-stream') {
    if (!r.ok) throw new Error(`GitHub ${method} ${path} ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(`GitHub ${method} ${path} ${r.status}: ${j.message || ''}`); e.status = r.status; throw e; }
  return j;
}

const R = () => `/repos/${secrets.repo}`;

export async function ensureLabel() {
  try { await gh(`${R()}/labels`, { method: 'POST', json: { name: LABEL, color: 'a3ac8c', description: 'Daily image batch for approval' } }); }
  catch (e) { if (e.status !== 422) throw e; } // 422 = already exists
}

// Every page: batches stay open for good now (her call, Dec 18), so there can be more than 100.
export async function listBatches(state = 'open') {
  const all = [];
  for (let page = 1; page <= 50; page++) {
    const items = await gh(`${R()}/issues?state=${state}&labels=${LABEL}&sort=created&direction=asc&per_page=100&page=${page}`);
    all.push(...items);
    if (items.length < 100) break;
  }
  return all.filter(i => !i.pull_request);
}

// The most recently touched batches, open or closed (used to find the last post time).
export async function recentBatches(n = 10) {
  const items = await gh(`${R()}/issues?state=all&labels=${LABEL}&sort=updated&direction=desc&per_page=${n}`);
  return items.filter(i => !i.pull_request);
}

export async function listByLabel(label, state = 'open') {
  const items = await gh(`${R()}/issues?state=${state}&labels=${encodeURIComponent(label)}&per_page=10`);
  return items.filter(i => !i.pull_request);
}
export async function ensureLabelNamed(name, color, description) {
  try { await gh(`${R()}/labels`, { method: 'POST', json: { name, color, description } }); }
  catch (e) { if (e.status !== 422) throw e; }
}
export const createIssueWithLabels = (title, body, labels) => gh(`${R()}/issues`, { method: 'POST', json: { title, body, labels } });
export const lockIssue = n => gh(`${R()}/issues/${n}/lock`, { method: 'PUT', json: { lock_reason: 'resolved' } });
export async function listComments(n) {
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await gh(`${R()}/issues/${n}/comments?per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}
export const createComment = (n, body) => gh(`${R()}/issues/${n}/comments`, { method: 'POST', json: { body } });

// The newest commit that changed this file, as of the commit this run checked out.
export async function lastCommitFor(path) {
  const at = process.env.GITHUB_SHA ? `&sha=${process.env.GITHUB_SHA}` : '';
  const list = await gh(`${R()}/commits?path=${encodeURIComponent(path)}&per_page=1${at}`);
  const c = list[0];
  return c ? { sha: c.sha, url: c.html_url, date: c.commit.committer?.date || c.commit.author?.date, message: c.commit.message.split('\n')[0] } : null;
}

export const getIssue = n => gh(`${R()}/issues/${n}`);
export const updateIssue = (n, patch) => gh(`${R()}/issues/${n}`, { method: 'PATCH', json: patch });
export const createIssue = (title, body) => gh(`${R()}/issues`, { method: 'POST', json: { title, body, labels: [LABEL] } });

export async function createRelease(tag, name, body) {
  return gh(`${R()}/releases`, { method: 'POST', json: { tag_name: tag, name, body, prerelease: true } });
}

export async function releaseByTag(tag) {
  try { return await gh(`${R()}/releases/tags/${encodeURIComponent(tag)}`); }
  catch (e) { if (e.status === 404) return null; throw e; }
}

// Has a finished batch (one with batch.json) been published at or after this time?
export async function finishedBatchSince(ms) {
  const rels = await gh(`${R()}/releases?per_page=30`);
  return rels.some(r => r.tag_name.startsWith('batch-') && r.assets.some(a => a.name === 'batch.json')
    && Date.parse(r.published_at || r.created_at) >= ms);
}

// Archive for her own images, posted ones included.
export async function ownArchive() {
  return (await releaseByTag('own-images')) || gh(`${R()}/releases`, { method: 'POST', json: { tag_name: 'own-images', name: 'My own images', body: 'Your own images the bot has posted, each with a .json of its caption, tags, notes and link.', prerelease: true } });
}

export async function anyBatchRelease() {
  const rels = await gh(`${R()}/releases?per_page=20`);
  return rels.some(r => r.tag_name.startsWith('batch-') && r.assets.some(a => a.name === 'batch.json'));
}

export async function uploadAsset(release, name, buf, type) {
  const url = release.upload_url.replace(/\{.*$/, '') + `?name=${encodeURIComponent(name)}`;
  for (let i = 0; ; i++) {
    try { return await gh(url, { method: 'POST', raw: buf, headers: { 'Content-Type': type } }); }
    catch (e) {
      if (i >= 2 || (e.status && e.status < 500 && e.status !== 429)) throw new Error(`Uploading ${name} to the release failed: ${e.message}`);
      await new Promise(r => setTimeout(r, 3000 * (i + 1)));
    }
  }
}

export async function downloadAsset(asset) {
  return gh(`${R()}/releases/assets/${asset.id}`, { headers: { Accept: 'application/octet-stream' } });
}

// Scheduled workflows in public repos switch off after 60 days without activity.
// A tiny commit every couple of weeks keeps the clock running.
export async function heartbeat(now = new Date()) {
  const path = `${R()}/contents/heartbeat.txt`;
  let sha = null, last = 0;
  try {
    const f = await gh(path);
    sha = f.sha;
    last = Date.parse(Buffer.from(f.content, 'base64').toString('utf8').trim()) || 0;
  } catch (e) { if (e.status !== 404) throw e; }
  if (now - last < 14 * 864e5) return false;
  await gh(path, { method: 'PUT', json: {
    message: 'Keep the schedule awake', content: Buffer.from(now.toISOString() + '\n').toString('base64'), ...(sha ? { sha } : {}),
  } });
  return true;
}

// Private state for the bot (the X sign-in), kept as an encrypted file on a
// draft release. Drafts are invisible to the public.
const STATE = 'x-auth-state';

async function stateRelease(create = false) {
  const rels = await gh(`${R()}/releases?per_page=100`);
  let rel = rels.find(r => r.draft && r.name === STATE);
  if (!rel && create) rel = await gh(`${R()}/releases`, { method: 'POST', json: { tag_name: STATE, name: STATE, draft: true, body: 'Private bot state. Leave this alone.' } });
  return rel || null;
}

export async function readState() {
  const rel = await stateRelease();
  const assets = (rel?.assets || []).filter(a => a.name.startsWith('state-')).sort((a, b) => b.name.localeCompare(a.name));
  return assets.length ? downloadAsset(assets[0]) : null;
}

// Writes the new state first, then removes older copies, so there's never a moment with none.
export async function writeState(buf) {
  const rel = await stateRelease(true);
  const name = `state-${String(Date.now()).padStart(15, '0')}.bin`;
  await uploadAsset(rel, name, buf, 'application/octet-stream');
  for (const a of rel.assets || []) if (a.name !== name) {
    try { await gh(`${R()}/releases/assets/${a.id}`, { method: 'DELETE' }); } catch {}
  }
}
