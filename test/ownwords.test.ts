import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sentences, notNamedFrom } from '../src/ownwords.ts';

test('only whole sentences are quoted, never the ragged ends of a chunk', () => {
  const chunk = 'ers and partners. Global Privacy Control. We recognize the Global Privacy Control (GPC) browser signal as a valid request to opt out. 6. How We Share Your Informa';
  const s = sentences(chunk);
  assert.ok(s.some((x) => x.startsWith('We recognize the Global Privacy Control')));
  assert.ok(!s.some((x) => x.startsWith('ers and') || x.endsWith('Informa')));
});

test('recipients the policy never names are listed from the agent\'s policy lines', () => {
  assert.deepEqual(notNamedFrom({ Meta: 'Your privacy policy (x) does not name Meta.', Pinterest: 'Your privacy policy says: "…Pinterest…"' }), ['Meta']);
});

test('numbered headings and run-in headings are cut off', () => {
  const s = sentences('x law. 6.3 With Your Consent. If we need to use or disclose any Personal Information in a way not identified here, we will notify you and obtain consent. Our Services may');
  assert.ok(s.includes('If we need to use or disclose any Personal Information in a way not identified here, we will notify you and obtain consent.'));
  const g = sentences('end. Global Privacy Control Please note that we also respond to and abide by opt-out preference signals. Next');
  assert.ok(g.includes('Please note that we also respond to and abide by opt-out preference signals.'));
});

test('a search word that is not a recipient is never listed as unnamed', () => {
  const lines = { 'identity graph data': 'does not name identity graph data', Attentive: 'does not name Attentive' };
  assert.deepEqual(notNamedFrom(lines, ['Attentive']), ['Attentive']);
});
