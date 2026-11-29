// The answer the owner gets by email, written as the sister's obituary (or her good news).
// Built only from the case files by fixed code, so every fact in it can be checked on the proof page.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CaseFile } from './evidence.ts';

const read = (p: string, d: any) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);
const lines = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const when = (iso: string) => iso.slice(0, 16).replace('T', ' ') + ' UTC';
const list = (xs: string[], and = 'and') => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${and} ${xs[xs.length - 1]}`);

export function obituary(dir: string, sisterNo: number, proofUrl: string): string {
  const c: CaseFile = read(join(dir, 'case.json'), null);
  if (!c) return '';
  const first = read(join(dir, c.runs[0] ?? 'run-1', 'run.json'), {});
  const own = read(join(dir, 'ownwords.json'), { quotes: [], notNamed: [] });
  const outcome = read(join(dir, 'outcome.json'), {});
  const deaths = lines(join(dir, 'steps.jsonl')).filter((s) => s.tool === 'room_restore' && !/^failed/.test(String(s.result))).length;
  const name = `${c.twin.name || 'Mira'} #${sisterNo}`;
  const fresh = c.runs.filter((r) => !(c.lockRuns ?? []).includes(r)).length;
  const visits = `${fresh} of ${fresh} fresh visits`;
  const did =
    first.consent === 'gpc' ? `Her browser sent the Global Privacy Control signal${first.consentClicked ? ` and she clicked "${first.consentClicked}"` : ''}.`
    : first.consent === 'refused' ? `She clicked "${first.consentClicked}" on the cookie banner.`
    : 'Nobody offered her a cookie choice.';
  const ghost = (outcome.reminders ?? [])[0];
  const ghostLine = ghost ? `Her ghost goes back on ${when(new Date(Date.parse(c.finishedAt) + Number(ghost.days) * 86400_000).toISOString()).slice(0, 10)} to see if they changed.` : '';
  const useHer = `Use her address at ${c.shop}, never yours: ${c.twin.email}\nReceipts sent to her come to you. Marketing stays with her.`;

  if (c.verdict.verdict === 'UNSAFE') {
    const gpcQuote = own.quotes.find((q: any) => q.about === 'gpc');
    const quote = (first.consent === 'gpc' ? gpcQuote : undefined) ?? own.quotes.find((q: any) => q.about !== 'gpc');
    return [
      `OBITUARY`,
      ``,
      `${name} was born in a sealed computer in Amsterdam and died at ${c.shop} on ${when(c.finishedAt)}.`,
      `${did} ${c.shop} gave her to ${list(c.verdict.confirmed)} anyway. It happened on ${visits}.`,
      quote ? `\nIn their own words: "${quote.text}"` : null,
      own.notNamed?.length ? `Their privacy policy never names ${list(own.notNamed, 'or')}.` : null,
      c.lock?.result === 'CLEAN' ? `\nFly locked ${c.lock.hosts.length} exits from outside her computer. On her next visit the sign-up still worked and nothing got out.` : null,
      `She died ${deaths} times, wiped back to a clean computer before every visit.`,
      (outcome.letters ?? []).some((l: any) => l.sent) ? `Her eulogy was a legal demand to ${(outcome.letters ?? []).find((l: any) => l.sent).to}.` : null,
      ghostLine || null,
      ``,
      useHer,
      ``,
      `Proof: ${proofUrl}`,
    ].filter((l) => l !== null).join('\n');
  }
  if (c.verdict.verdict === 'SAFE') {
    return [
      `Good news. ${name} is alive.`,
      ``,
      `${did} ${c.shop} kept her address to itself on ${visits}.`,
      ghostLine || null,
      ``,
      useHer,
      ``,
      `Proof: ${proofUrl}`,
    ].filter((l) => l !== null).join('\n');
  }
  return [`${name} could not get in at ${c.shop} this time, so there is no verdict.`, ``, `Proof: ${proofUrl}`].join('\n');
}
