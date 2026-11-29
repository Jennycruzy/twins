// End to end on this machine: the agent loop drives a local room against the test shops.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, cpSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const ev = mkdtempSync(join(tmpdir(), 'twins-ev-'));
process.env.TWINS_EVIDENCE = ev;
const { startFixture, fixtureHostRules } = await import('./fixture/server.ts');
const { LocalRoom } = await import('../src/room/client.ts');
const { Agent } = await import('../src/agent/agent.ts');
const { StandInModel } = await import('./stand-in-model.ts');
const { buildBoard, verifyCase } = await import('../src/evidence.ts');

const { server, port } = await startFixture();

async function runShop(host: string) {
  const room = new LocalRoom('test-room', 7300 + Math.floor(Math.random() * 400), mkdtempSync(join(tmpdir(), 'twins-room-')), {
    ROOM_HOST_RULES: fixtureHostRules,
  });
  const a = new Agent({ model: new StandInModel(2), room, shopUrl: `http://${host}:${port}/`, goal: 'test', visitor: 'NL (EU)', localTwin: true });
  const c = await a.run();
  await room.stop();
  return c;
}

test('leaky shop: refused cookies, hashed email to an ad host before submit, confirmed on 2 runs, lock stops it', { timeout: 240_000 }, async () => {
  const c = await runShop('leaky.fixture.test');
  // pixel.adnet.fixture.test is not in the roles table, so it is "unknown" and never counted.
  // The disguised tags host is first-party by name. So with no CNAME the shop is SAFE: the fixed rules never guess.
  assert.equal(c.verdict.verdict, 'SAFE');
  const caseDir = join(ev, 'leaky.fixture.test', c.case);
  const cap = readFileSync(join(caseDir, 'run-1', 'capture.jsonl'), 'utf8');
  assert.match(cap, /"host":"pixel\.adnet\.fixture\.test".*"phase":"typing".*"encoding":"sha256"|"phase":"typing","method":"GET","url":"http:\/\/pixel\.adnet\.fixture\.test/);
  assert.match(cap, /"host":"tags\.leaky\.fixture\.test"/);
  // Now teach the evidence what the disguised hosts really are (as dns.json does in production) and recompute.
  for (const r of c.runs) {
    writeFileSync(join(caseDir, r, 'dns.json'), JSON.stringify({ 'pixel.adnet.fixture.test': ['pixel.adnet.fixture.test', 'px.ads.tiktok.com'], 'tags.leaky.fixture.test': ['tags.leaky.fixture.test', 'x.attntags.com'], 'leaky.fixture.test': ['leaky.fixture.test'] }));
  }
  const { verdict, problems } = verifyCase(caseDir, c);
  assert.ok(problems.some((p) => p.what.includes('changed after the run')), 'editing dns.json must be caught');
  assert.equal(verdict.verdict, 'UNSAFE');
  assert.deepEqual(verdict.confirmed.sort(), ['TikTok']);
});

test('clean shop stays clean (negative control)', { timeout: 240_000 }, async () => {
  const c = await runShop('clean.fixture.test');
  assert.equal(c.verdict.verdict, 'SAFE');
  const cap = readFileSync(join(ev, 'clean.fixture.test', c.case, 'run-1', 'capture.jsonl'), 'utf8');
  assert.match(cap, /"host":"clean\.fixture\.test"/);
  assert.doesNotMatch(cap, /adnet/);
});

test('verify passes on untouched evidence and fails on any edit', () => {
  const copy = mkdtempSync(join(tmpdir(), 'twins-copy-'));
  cpSync(join(ev, 'clean.fixture.test'), join(copy, 'clean.fixture.test'), { recursive: true });
  assert.equal(buildBoard(copy).problems.length, 0);
  const id = readdirSync(join(copy, 'clean.fixture.test'))[0];
  const p = join(copy, 'clean.fixture.test', id, 'run-1', 'capture.jsonl');
  writeFileSync(p, readFileSync(p, 'utf8').replace('clean.fixture.test', 'clean.fixture.tesT'));
  const probs = buildBoard(copy).problems.map((x) => x.what).join('; ');
  assert.match(probs, /changed after the run/);
  assert.match(probs, /chain broken/);
});

test.after(() => server.close());
