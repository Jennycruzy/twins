import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { needlesFor, findNeedle } from '../src/needles.ts';
import { classifyRun, selfCheck, type Hit } from '../src/classify.ts';
import { unmask } from '../src/unmask.ts';
import { vendorFor, registrable } from '../src/roles.ts';
import { fillLetter, lawFor } from '../src/letters.ts';

const email = 'Maya.K7@agentmail.to';
const e = 'maya.k7@agentmail.to';

test('needles find every encoding', () => {
  const n = needlesFor(email);
  const sha = createHash('sha256').update(e).digest('hex');
  assert.equal(findNeedle(`https://ct.pinterest.com/v3/?em=${sha.toUpperCase()}`, n)?.encoding, 'sha256');
  assert.equal(findNeedle(`x=${encodeURIComponent(e)}`, n)?.encoding, 'url-encoded');
  assert.equal(findNeedle(`{"email":"${e}"}`, n)?.encoding, 'plain');
  assert.equal(findNeedle(Buffer.from(e).toString('base64'), n)?.encoding, 'base64');
  assert.equal(findNeedle(createHash('md5').update(e).digest('hex'), n)?.encoding, 'md5');
  assert.equal(findNeedle('nothing here', n), null);
});

test('roles table', () => {
  assert.equal(vendorFor('ct.pinterest.com')?.company, 'Pinterest');
  assert.equal(vendorFor('analytics.tiktok.com')?.role, 'ad-network');
  assert.equal(vendorFor('a.klaviyo.com')?.role, 'shop-tool');
  assert.equal(vendorFor('notpinterest.com'), null);
  assert.equal(registrable('www.marksandspencer.co.uk'), 'marksandspencer.co.uk');
});

const hit = (host: string, phase: Hit['phase'], encoding: Hit['encoding'] = 'sha256'): Hit => ({ seq: 0, t: 0, phase, method: 'GET', url: `https://${host}/x`, host, encoding, where: 'url' });

test('classify: ad network after refusal is a leak; shop tool after submit is not', () => {
  const r = classifyRun('allbirds.com', 'refused', [hit('www.facebook.com', 'submit'), hit('a.klaviyo.com', 'submit', 'plain'), hit('www.allbirds.com', 'submit', 'plain')]);
  const by = Object.fromEntries(r.recipients.map((x) => [x.company, x]));
  assert.equal(by['Meta (Facebook)'].leak, true);
  assert.equal(by['Klaviyo'].leak, false);
  assert.equal(by['the shop itself'].leak, false);
  assert.equal(r.outsideCount, 1);
});

test('classify: accepted cookies is never a leak for ad networks', () => {
  const r = classifyRun('x.com', 'accepted', [hit('www.facebook.com', 'submit')]);
  assert.equal(r.leak, false);
});

test('classify: disguised first-party host unmasked to the shop tool, before submit = leak', async () => {
  const fake = async (h: string) => ({ 'khmms.allbirds.com': ['khmms.eat.attntags.com'] } as Record<string, string[]>)[h] ?? [];
  const u = await unmask('khmms.allbirds.com', fake);
  assert.deepEqual(u.chain, ['khmms.allbirds.com', 'khmms.eat.attntags.com']);
  const r = classifyRun('allbirds.com', 'refused', [hit('khmms.allbirds.com', 'typing', 'base64')], { 'khmms.allbirds.com': u.chain });
  assert.equal(r.recipients[0].company, 'Attentive');
  assert.equal(r.recipients[0].leak, true);
  assert.equal(r.recipients[0].beforeSubmit, true);
});

test('unknown hosts are shown, never counted', () => {
  const r = classifyRun('shop.com', 'none', [hit('mystery-tracker.io', 'submit')]);
  assert.equal(r.recipients[0].role, 'unknown');
  assert.equal(r.leak, false);
});

test('self-check needs the same company on every fresh run', () => {
  const a = classifyRun('s.com', 'refused', [hit('www.facebook.com', 'submit'), hit('ct.pinterest.com', 'submit')]);
  const b = classifyRun('s.com', 'refused', [hit('www.facebook.com', 'submit')]);
  const v = selfCheck([a, b]);
  assert.equal(v.verdict, 'UNSAFE');
  assert.deepEqual(v.confirmed, ['Meta (Facebook)']);
  assert.deepEqual(v.maybe, ['Pinterest']);
  assert.equal(selfCheck([a]).verdict, 'MAYBE');
  assert.equal(selfCheck([null, null]).verdict, 'NOT_RUN');
  const c = classifyRun('s.com', 'refused', []);
  assert.equal(selfCheck([c, c]).verdict, 'SAFE');
});

test('letter is filled only from fields and the law table', () => {
  const l = fillLetter({ twinEmail: e, twinName: 'Maya', legalName: 'Allbirds', shopUrl: 'https://www.allbirds.com', dateUtc: '2026-11-29 10:00 UTC', visitorCountry: 'IE (EU)', consentAction: 'clicked "Decline"', bannerShort: 'We use cookies', encoding: 'sha256', recipients: 'Meta (Facebook) (www.facebook.com)', policyLines: ['Your privacy policy (https://x/privacy) does not name Meta.'], proofLink: 'https://app.box.com/s/abc', law: lawFor('IE (EU)') });
  assert.match(l.text, /GDPR Articles 17\(1\)\(d\)/);
  assert.match(l.text, /within 30 days/);
  assert.match(l.text, /app\.box\.com\/s\/abc/);
  assert.equal(lawFor('US (California)').days, 45);
});

test('letters go only to the shops the owner listed', async () => {
  const { maySendLetter } = await import('../src/agent/agent.ts');
  assert.equal(maySendLetter('allbirds.com', true, 'allbirds.com'), true);
  assert.equal(maySendLetter('everlane.com', true, 'allbirds.com'), false);
  assert.equal(maySendLetter('allbirds.com', true, 'www.allbirds.com, tentree.com'), true);
  assert.equal(maySendLetter('allbirds.com', false, 'allbirds.com'), false);
  assert.equal(maySendLetter('everlane.com', true, ''), true);
});

test('a visit whose page never loaded does not count; older visits without the field still do', async () => {
  const { visitCounts } = await import('../src/evidence.ts');
  assert.equal(visitCounts({ reachedBox: true, pageLoaded: true }), true);
  assert.equal(visitCounts({ reachedBox: true, pageLoaded: false }), false);
  assert.equal(visitCounts({ reachedBox: false, pageLoaded: true }), false);
  assert.equal(visitCounts({ reachedBox: true }), true);
});

test('only cookie or consent text is quoted as the cookie banner', async () => {
  const { isCookieText } = await import('../src/agent/agent.ts');
  assert.equal(isCookieText('We use cookies and similar technologies to improve your experience. Accept / Decline'), true);
  assert.equal(isCookieText('CloseTerms of serviceLast Updated: August 6, 2026Welcome to Allbirds, operated by AB Dnam, LLC'), false);
  assert.equal(isCookieText('15% Off Your First Order. No Strings Attached. Except your email.'), false);
  assert.equal(isCookieText(undefined), false);
});

test('only capture lines up to the recorder head count; a head outside the chain is a problem', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { readHits, sha } = await import('../src/evidence.ts');
  const d = mkdtempSync(join(tmpdir(), 'head-'));
  let prev = '';
  const out: string[] = [];
  for (let i = 0; i < 3; i++) {
    const rec = { seq: i, t: i, phase: 'submit', method: 'GET', url: `https://x${i}.test/`, host: `x${i}.test`, encoding: 'plain', where: 'url' };
    prev = sha(prev + JSON.stringify(rec));
    out.push(JSON.stringify({ ...rec, chain: prev }));
    if (i === 1) writeFileSync(join(d, 'head.txt'), prev);
  }
  writeFileSync(join(d, 'capture.jsonl'), out.join('\n') + '\n');
  const head = JSON.parse(out[1]).chain;
  assert.equal(readHits(d).length, 3);
  assert.deepEqual(readHits(d, head).map((h) => h.host), ['x0.test', 'x1.test']);
});
