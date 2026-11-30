// The outside clock's endpoint: with nothing due and nothing running, home says it is idle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.TWINS_EVIDENCE = mkdtempSync(join(tmpdir(), 'twins-ev-'));
process.env.TWINS_ENV_FILE = join(tmpdir(), 'no-such-twins.env');
process.env.TWINS_FRONT_INBOX = '';
process.env.TWINS_TWIN_INBOX = '';
const { server } = await import('../src/home/server.ts');

test('tick on an idle home: nothing due, not busy', async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as { port: number };
  const j = await (await fetch(`http://127.0.0.1:${port}/api/tick`)).json();
  assert.deepEqual(j, { due: 0, busy: false });
  // Ask before you sign up: an unknown shop gets an offer, nonsense gets a plain error.
  const u = await (await fetch(`http://127.0.0.1:${port}/api/lookup?shop=www.example-shop.com`)).json();
  assert.deepEqual(u, { shop: 'example-shop.com', known: false });
  const bad = await fetch(`http://127.0.0.1:${port}/api/lookup?shop=not a shop`);
  assert.equal(bad.status, 400);
  server.close();
});
