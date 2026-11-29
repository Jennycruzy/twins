import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { obituary } from '../src/obituary.ts';
import { classifyRunDir } from '../src/evidence.ts';
import { selfCheck } from '../src/classify.ts';

const EV = join(import.meta.dirname, '..', 'evidence');
const ALLBIRDS = join(EV, 'allbirds.com', '20261129T044758-7f8b');
const HARRYS = join(EV, 'harrys.com', '20261129T054428-977a');
const AWAY = join(EV, 'awaytravel.com', '20261129T052733-14ad');
const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

test('every company in an obituary is one the raw captures confirm on every fresh visit', () => {
  const c = json(join(ALLBIRDS, 'case.json'));
  const fresh = c.runs.filter((r: string) => !c.lockRuns.includes(r));
  const again = selfCheck(fresh.map((r: string) => classifyRunDir(join(ALLBIRDS, r)).cls));
  const text = obituary(ALLBIRDS, 2, 'https://example/proof');
  assert.ok(text.startsWith('OBITUARY'));
  assert.deepEqual([...again.confirmed].sort(), [...c.verdict.confirmed].sort());
  assert.ok(again.confirmed.length > 0 && again.maybe.length > 0);
  for (const who of again.confirmed) assert.ok(text.includes(who), `missing ${who}`);
  // Nothing that is only a "maybe" is ever written as a recipient.
  const gave = text.split('\n').find((l) => l.includes('gave her to'))!;
  for (const who of again.maybe) assert.ok(!gave.includes(who), `maybe ${who} named as a recipient`);
  assert.ok(gave.includes(`${fresh.length} of ${fresh.length} fresh visits`));
});

test('the deaths, address and proof link come straight from the case files', () => {
  const c = json(join(ALLBIRDS, 'case.json'));
  const restores = readFileSync(join(ALLBIRDS, 'steps.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    .filter((s) => s.tool === 'room_restore' && !/^failed/.test(String(s.result))).length;
  const text = obituary(ALLBIRDS, 2, 'https://example/proof');
  assert.ok(text.includes(`She died ${restores} times`));
  assert.ok(text.includes(c.twin.email));
  assert.ok(text.includes(`${c.twin.name} #2`));
  assert.ok(text.endsWith('Proof: https://example/proof'));
  assert.equal(text.includes('Fly locked'), c.lock?.result === 'CLEAN');
});

test('a shop that kept the address gets good news, not an obituary', () => {
  const text = obituary(HARRYS, 11, 'p');
  assert.ok(text.startsWith('Good news.'));
  assert.ok(!/OBITUARY|died|gave her to/.test(text));
});

test('a visit that could not get in says so and claims nothing', () => {
  const text = obituary(AWAY, 7, 'p');
  assert.match(text, /could not get in/);
  assert.ok(!/gave her|kept her|Good news/.test(text));
});

test('the visit count follows the case, never a fixed number', () => {
  const d = mkdtempSync(join(tmpdir(), 'obit-'));
  for (const r of ['run-1', 'run-2', 'run-3', 'run-4']) { mkdirSync(join(d, r)); writeFileSync(join(d, r, 'run.json'), JSON.stringify({ consent: 'refused', consentClicked: 'Reject all' })); }
  writeFileSync(join(d, 'case.json'), JSON.stringify({
    case: 'x', shop: 'shop.test', twin: { name: 'Mira', email: 'm@t' }, runs: ['run-1', 'run-2', 'run-3', 'run-4'], lockRuns: ['run-4'],
    verdict: { verdict: 'UNSAFE', confirmed: ['Meta (Facebook)'], maybe: [] }, finishedAt: '2026-11-29T10:00:00.000Z',
  }));
  const text = obituary(d, 3, 'p');
  assert.ok(text.includes('3 of 3 fresh visits'));
  assert.ok(text.includes('She clicked "Reject all"'));
  assert.ok(!text.includes('Fly locked'));
});

test('no case file, no obituary', () => {
  assert.equal(obituary(mkdtempSync(join(tmpdir(), 'obit-')), 1, 'p'), '');
});
