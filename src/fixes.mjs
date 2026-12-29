// Repaired pictures (Dec 29). To replace one image of a batch, put the new file at
// fixes/<batch tag>/<number>.jpg (or .png), e.g. fixes/batch-2026-12-29/07.jpg. The original stays in the batch's release.
import { readFileSync, existsSync } from 'node:fs';

const ROOT = new URL('../fixes/', import.meta.url);

export function fixedCopy(tag, n) {
  if (!/^[\w.-]+$/.test(tag || '') || !/^\d+$/.test(n || '')) return null;
  for (const ext of ['jpg', 'png']) {
    const f = new URL(`${tag}/${n}.${ext}`, ROOT);
    if (existsSync(f)) return { name: `${n}.${ext}`, buf: readFileSync(f) };
  }
  return null;
}
