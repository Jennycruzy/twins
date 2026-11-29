// A dropped connector link must not throw away a run; running out of credit must stop at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const ev = mkdtempSync(join(tmpdir(), 'twins-ev-'));
process.env.TWINS_EVIDENCE = ev;
const { startFixture, fixtureHostRules } = await import('./fixture/server.ts');
const { LocalRoom } = await import('../src/room/client.ts');
const { Agent } = await import('../src/agent/agent.ts');
const { StandInModel } = await import('./stand-in-model.ts');

const { server, port } = await startFixture();

// Wraps the stand-in: throws `error` on the calls listed in `failOn` (1-based).
function flaky(failOn: (n: number) => boolean, error: string) {
  const m = new StandInModel(2);
  let n = 0;
  const chat = m.chat.bind(m);
  m.chat = async (...a: Parameters<typeof chat>) => {
    n++;
    if (failOn(n)) throw new Error(error);
    return chat(...a);
  };
  return { m, calls: () => n };
}

async function run(model: any) {
  const room = new LocalRoom('test-room', 7300 + Math.floor(Math.random() * 400), mkdtempSync(join(tmpdir(), 'twins-room-')), { ROOM_HOST_RULES: fixtureHostRules });
  const a = new Agent({ model, room, shopUrl: `http://clean.fixture.test:${port}/`, goal: 'test', visitor: 'NL (EU)', localTwin: true });
  try {
    return { c: await a.run(), a };
  } catch (e) {
    return { e: e as Error, a };
  } finally {
    await room.stop();
  }
}

test('a model call that drops once is tried again and the run finishes', { timeout: 240_000 }, async () => {
  const { m } = flaky((n) => n === 3, 'TypeError: fetch failed');
  const { c, e } = await run(m);
  assert.equal(e, undefined);
  assert.equal(c!.verdict.verdict, 'SAFE');
});

test('out of credit stops at once, and a run with no visits saves nothing', { timeout: 60_000 }, async () => {
  const f = flaky(() => true, 'ollama /api/chat -> 402: {"error":"Add usage credits"}');
  const { e, a } = await run(f.m);
  assert.match(String(e), /402/);
  assert.equal(f.calls(), 1);
  assert.equal(existsSync(join(a.dir, 'case.json')), false);
});

test('a run that dies after both fresh visits keeps its verdict', { timeout: 300_000 }, async () => {
  // The link goes down for good as soon as the agent has saved both fresh visits.
  let agent: any;
  const f = flaky(() => (agent?.runs?.length ?? 0) >= 2, 'TypeError: fetch failed');
  const room = new LocalRoom('test-room', 7300 + Math.floor(Math.random() * 400), mkdtempSync(join(tmpdir(), 'twins-room-')), { ROOM_HOST_RULES: fixtureHostRules });
  agent = new Agent({ model: f.m, room, shopUrl: `http://clean.fixture.test:${port}/`, goal: 'test', visitor: 'NL (EU)', localTwin: true });
  let e: unknown;
  try { await agent.run(); } catch (x) { e = x; } finally { await room.stop(); }
  assert.match(String(e), /fetch failed/);
  const c = JSON.parse(readFileSync(join(agent.dir, 'case.json'), 'utf8'));
  assert.equal(c.runs.length, 2);
  assert.equal(c.verdict.verdict, 'SAFE');
  assert.match(readFileSync(join(agent.dir, 'steps.jsonl'), 'utf8'), /"tool":"run_error"/);
});

test.after(() => server.close());
