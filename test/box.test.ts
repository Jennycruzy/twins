import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// A stand-in for Box behind the gateway: folders, uploads and downloads kept in memory.
process.env.TWINS_CONN_BOX = 'box/test-conn';
const stored = new Map<string, Buffer>();
let uploads = 0;
let next = 100;
globalThis.fetch = (async (url: string, init: any = {}) => {
  const u = new URL(url);
  if (u.pathname.endsWith('/2.0/folders')) return new Response(JSON.stringify({ id: String(next++) }), { status: 201 });
  if (u.pathname.includes('/upload/files/content')) {
    const f = (init.body as FormData).get('file') as Blob;
    const id = String(next++);
    stored.set(id, Buffer.from(await f.arrayBuffer()));
    uploads++;
    return new Response(JSON.stringify({ entries: [{ id }] }), { status: 201 });
  }
  const m = u.pathname.match(/\/2\.0\/files\/(\d+)\/content$/);
  if (m) return new Response(stored.get(m[1]) ?? null, { status: stored.has(m[1]) ? 200 : 404 });
  return new Response('{}', { status: 404 });
}) as typeof fetch;

const { fileCase, checkBox } = await import('../src/connectors/box.ts');

const dir = mkdtempSync(join(tmpdir(), 'twins-box-'));
mkdirSync(join(dir, 'run-1', 'screens'), { recursive: true });
writeFileSync(join(dir, 'case.json'), '{"case":"c1"}');
writeFileSync(join(dir, 'run-1', 'capture.jsonl'), 'line\n');
writeFileSync(join(dir, 'run-1', 'screens', 'a.png'), Buffer.from([1, 2, 3]));

test('a case is filed file for file, and filing again uploads nothing new', async () => {
  const r = await fileCase(dir, 'shop.example', 'c1', 'UNSAFE');
  assert.equal(Object.keys(r.files).length, 3);
  assert.equal(uploads, 3);
  await fileCase(dir, 'shop.example', 'c1', 'UNSAFE');
  assert.equal(uploads, 3);
});

test('verify --box passes on true copies and catches a changed Box copy', async () => {
  assert.deepEqual((await checkBox(dir)).problems, []);
  const first = [...stored.keys()][0];
  stored.set(first, Buffer.from('tampered'));
  const r = await checkBox(dir);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /Box copy does not match/);
});
