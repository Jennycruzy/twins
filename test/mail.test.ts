import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { attribute } from '../src/home/mailroom.ts';

const root = mkdtempSync(join(tmpdir(), 'twins-mail-'));
function mk(shop: string, email: string, finishedAt: string, letters: object[] = []) {
  const dir = join(root, shop, finishedAt);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'outcome.json'), JSON.stringify({ letters }));
  return { dir, c: { shop, twin: { name: 'Mira', email }, finishedAt } as any };
}
const cases = [
  mk('allbirds.com', 'mira.x@agentmail.to', '2026-11-29T03'),
  mk('allbirds.com', 'mira.x+allbirdscom-ffa6@agentmail.to', '2026-11-29T04'),
  mk('tentree.com', 'mira.x+tentreecom-6d14@agentmail.to', '2026-11-29T05', [{ to: 'privacy@tentree.com', sent: true }]),
];

test('a reply to the erasure demand goes to its own case, not the newest case on the base address', () => {
  const a = attribute(['Mira Z <mira.x@agentmail.to>'], 'tentree online support <support@tentree.com>', "Your tentree inquiry - we're here to help!", cases);
  assert.equal(a.shop, 'tentree.com');
  assert.equal(a.how, 'letter-reply');
});

test('the exact per-shop address names the shop, whoever sent it', () => {
  const a = attribute(['mira.x+allbirdscom-ffa6@agentmail.to'], 'News <hi@adnetwork.example>', 'Deals', cases);
  assert.equal(a.shop, 'allbirds.com');
  assert.equal(a.how, 'address');
});

test('mail to the base address from the shop itself is matched by sender, never as a leak', () => {
  const a = attribute(['mira.x@agentmail.to'], 'Allbirds <hello@mail.allbirds.com>', 'Join the flock', cases);
  assert.equal(a.shop, 'allbirds.com');
  assert.equal(a.how, 'sender');
});

test('mail to the base address from an unknown company is not pinned on any shop', () => {
  const a = attribute(['mira.x@agentmail.to'], 'Promo <deals@stranger.example>', 'You won', cases);
  assert.equal(a.how, 'none');
  assert.equal(a.shop, undefined);
});
