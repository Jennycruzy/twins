// Evidence on disk, and the checks that let anyone recompute every number from it.
//
// evidence/<shop>/<case>/case.json            what the agent concluded, and the lock result
// evidence/<shop>/<case>/<run>/run.json        visitor, consent action, room kind, restore time
// evidence/<shop>/<case>/<run>/capture.jsonl   recorder lines, hash-chained
// evidence/<shop>/<case>/<run>/dns.json        CNAME chains at capture time
// evidence/<shop>/<case>/<run>/screens/*.jpg   what the twin saw
// evidence/<shop>/<case>/<run>/manifest.json   SHA-256 of every file above
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { classifyRun, selfCheck, type Hit, type Consent, type RunClass, type SelfCheck } from './classify.ts';
import { ROLES_VERSION } from './roles.ts';

export const EVIDENCE = process.env.TWINS_EVIDENCE ?? join(process.cwd(), 'evidence');

export interface RunMeta {
  run: string;
  shop: string;
  url: string;
  visitor: string; // e.g. "IE (EU)"
  consent: Consent;
  consentClicked: string; // the exact button text the twin clicked, or ''
  bannerText: string;
  room: { kind: 'sprite' | 'local'; name: string; restoreMs: number; restoreHow: string; checkpoint?: string };
  lock: Array<Record<string, string>>; // network rules active during this run
  reachedBox: boolean;
  submitted: boolean;
  pageLoaded?: boolean; // false when the shop's page never finished loading (older runs: not recorded = loaded)
  startedAt: string;
  twinEmailSha256: string; // the twin address itself is in case.json; runs carry only its hash
  chainHead: string;
}

export interface CaseFile {
  case: string;
  shop: string;
  twin: { name: string; email: string };
  goal: string;
  runs: string[]; // before the lock
  lockRuns: string[]; // after the lock
  verdict: SelfCheck;
  lock?: { hosts: string[]; result: 'CLEAN' | 'STILL_LEAKS' | 'NOT_RUN'; signupStillWorks: boolean };
  jev: Array<{ id: string; question: string; answer: unknown; model?: string }>;
  rolesVersion: string;
  finishedAt: string;
}

function sha(buf: Buffer | string): string {
  return createHash('sha256').update(buf).digest('hex');
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

export function writeManifest(runDir: string): void {
  const files: Record<string, string> = {};
  for (const p of walk(runDir).sort()) {
    const rel = relative(runDir, p);
    if (rel === 'manifest.json') continue;
    files[rel] = sha(readFileSync(p));
  }
  writeFileSync(join(runDir, 'manifest.json'), JSON.stringify({ files }, null, 1));
}

// Errors that mean nothing left the machine: the name was refused (the lock), or no connection opened.
export const NEVER_LEFT = /ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED|ERR_BLOCKED_BY_CLIENT|ERR_CONNECTION_REFUSED|ERR_ADDRESS_UNREACHABLE|blockedbyclient/i;

// Only lines up to the head the recorder reported are counted: anything written after it is kept in
// the file but is not evidence. (Older runs could gain a line between capture and close.)
export function readHits(runDir: string, head = ''): Hit[] {
  const p = join(runDir, 'capture.jsonl');
  if (!existsSync(p)) return [];
  let lines = readFileSync(p, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
  const at = head ? lines.findIndex((l) => l.chain === head) : -1;
  if (at >= 0) lines = lines.slice(0, at + 1);
  const stopped = new Set(lines.filter((l) => l.failedSeq !== undefined && NEVER_LEFT.test(l.error)).map((l) => l.failedSeq));
  return lines.filter((l) => l.failedSeq === undefined && !stopped.has(l.seq));
}

function chainLines(runDir: string): string[] {
  const p = join(runDir, 'capture.jsonl');
  return existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter((x) => x.trim()).map((l) => JSON.parse(l).chain) : [];
}

export function checkChain(runDir: string): { ok: boolean; head: string; problem?: string } {
  const p = join(runDir, 'capture.jsonl');
  if (!existsSync(p)) return { ok: false, head: '', problem: 'capture.jsonl missing' };
  let prev = '';
  for (const l of readFileSync(p, 'utf8').split('\n').filter((x) => x.trim())) {
    const { chain, ...rec } = JSON.parse(l);
    const h = sha(prev + JSON.stringify(rec));
    if (h !== chain) return { ok: false, head: prev, problem: `chain broken at seq ${rec.seq}` };
    prev = h;
  }
  return { ok: true, head: prev };
}

// A visit counts toward a verdict only if the sign-up box was reached and the shop's page actually loaded.
export function visitCounts(meta: Pick<RunMeta, 'reachedBox' | 'pageLoaded'>): boolean {
  return meta.reachedBox && meta.pageLoaded !== false;
}

export function classifyRunDir(runDir: string): { meta: RunMeta; cls: RunClass } {
  const meta: RunMeta = JSON.parse(readFileSync(join(runDir, 'run.json'), 'utf8'));
  const chains = existsSync(join(runDir, 'dns.json')) ? JSON.parse(readFileSync(join(runDir, 'dns.json'), 'utf8')) : {};
  return { meta, cls: classifyRun(meta.shop, meta.consent, readHits(runDir, meta.chainHead), chains) };
}

export function caseDir(shop: string, id: string): string {
  return join(EVIDENCE, shop, id);
}

export function saveCase(c: CaseFile): void {
  const d = caseDir(c.shop, c.case);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'case.json'), JSON.stringify(c, null, 1));
}

export function loadCases(root = EVIDENCE): Array<{ dir: string; c: CaseFile }> {
  if (!existsSync(root)) return [];
  const out: Array<{ dir: string; c: CaseFile }> = [];
  for (const shop of readdirSync(root)) {
    const sd = join(root, shop);
    if (!statSync(sd).isDirectory()) continue;
    for (const id of readdirSync(sd)) {
      const p = join(sd, id, 'case.json');
      if (existsSync(p)) out.push({ dir: join(sd, id), c: JSON.parse(readFileSync(p, 'utf8')) });
    }
  }
  return out.sort((a, b) => a.c.finishedAt.localeCompare(b.c.finishedAt));
}

export interface Problem {
  where: string;
  what: string;
}

// Recompute everything for one case from raw files. Returns problems; empty = verified.
export function verifyCase(dir: string, c: CaseFile): { problems: Problem[]; verdict: SelfCheck; lockClean: boolean | null } {
  const problems: Problem[] = [];
  const classOf = (runs: string[]) =>
    runs.map((r) => {
      const rd = join(dir, r);
      if (!existsSync(join(rd, 'manifest.json'))) {
        problems.push({ where: `${c.shop}/${c.case}/${r}`, what: 'manifest missing' });
        return null;
      }
      const man = JSON.parse(readFileSync(join(rd, 'manifest.json'), 'utf8')).files as Record<string, string>;
      for (const [rel, h] of Object.entries(man)) {
        const p = join(rd, rel);
        if (!existsSync(p)) problems.push({ where: `${c.shop}/${c.case}/${r}/${rel}`, what: 'file missing' });
        else if (sha(readFileSync(p)) !== h) problems.push({ where: `${c.shop}/${c.case}/${r}/${rel}`, what: 'file was changed after the run' });
      }
      for (const p of walk(rd)) {
        const rel = relative(rd, p);
        if (rel !== 'manifest.json' && !(rel in man)) problems.push({ where: `${c.shop}/${c.case}/${r}/${rel}`, what: 'file added after the run' });
      }
      const ch = checkChain(rd);
      if (!ch.ok) problems.push({ where: `${c.shop}/${c.case}/${r}/capture.jsonl`, what: ch.problem ?? 'chain' });
      const { meta, cls } = classifyRunDir(rd);
      // The recorder's head must be a line of this chain; lines after it are kept but not counted.
      if (meta.chainHead && ch.ok && !chainLines(rd).includes(meta.chainHead)) problems.push({ where: `${c.shop}/${c.case}/${r}`, what: 'capture does not match the recorder head' });
      return visitCounts(meta) ? cls : null;
    });
  const verdict = selfCheck(classOf(c.runs));
  if (verdict.verdict !== c.verdict.verdict || verdict.confirmed.join() !== c.verdict.confirmed.join()) {
    problems.push({ where: `${c.shop}/${c.case}`, what: `stored verdict ${c.verdict.verdict} [${c.verdict.confirmed}] but evidence gives ${verdict.verdict} [${verdict.confirmed}]` });
  }
  let lockClean: boolean | null = null;
  if (c.lock && c.lockRuns.length) {
    // Only visits made with the final lock rules count for the lock result.
    const rulesOf = (r: string) => JSON.stringify(JSON.parse(readFileSync(join(dir, r, 'run.json'), 'utf8')).lock);
    const last = rulesOf(c.lockRuns[c.lockRuns.length - 1]);
    const finalRuns = c.lockRuns.filter((r) => rulesOf(r) === last);
    classOf(c.lockRuns.filter((r) => !finalRuns.includes(r)));
    const lr = classOf(finalRuns);
    lockClean = lr.every((x) => x !== null && !x.leak);
    const stored = c.lock.result === 'CLEAN';
    if (lockClean !== stored) problems.push({ where: `${c.shop}/${c.case}`, what: `stored lock result ${c.lock.result} but evidence gives ${lockClean ? 'CLEAN' : 'STILL_LEAKS'}` });
  }
  if (c.rolesVersion !== ROLES_VERSION) problems.push({ where: `${c.shop}/${c.case}`, what: `made with roles table v${c.rolesVersion}, repo has v${ROLES_VERSION}` });
  return { problems, verdict, lockClean };
}

export interface Board {
  generatedFrom: string;
  shopsTested: number;
  shopsReached: number;
  unsafe: number;
  safe: number;
  maybe: number;
  notRun: number;
  locksClean: number;
  locksTried: number;
  rows: Array<{ shop: string; case: string; verdict: string; confirmed: string[]; consent: string; visitor: string; room: string; finishedAt: string; lock: string }>;
}

// The latest case per shop decides the board row.
export function buildBoard(root = EVIDENCE): { board: Board; problems: Problem[] } {
  const latest = new Map<string, { dir: string; c: CaseFile }>();
  for (const x of loadCases(root)) latest.set(x.c.shop, x);
  const problems: Problem[] = [];
  const rows: Board['rows'] = [];
  let locksClean = 0;
  let locksTried = 0;
  for (const { dir, c } of latest.values()) {
    const v = verifyCase(dir, c);
    problems.push(...v.problems);
    const first = c.runs[0] ? classifyRunDir(join(dir, c.runs[0])).meta : null;
    if (v.lockClean !== null) {
      locksTried++;
      if (v.lockClean) locksClean++;
    }
    rows.push({
      shop: c.shop,
      case: c.case,
      verdict: v.verdict.verdict,
      confirmed: v.verdict.confirmed,
      consent: first ? (first.consent === 'gpc' ? `GPC signal on${first.consentClicked ? `, clicked "${first.consentClicked}"` : ''}` : first.consentClicked ? `clicked "${first.consentClicked}"` : first.consent === 'none' ? 'no banner shown' : first.consent) : '',
      visitor: first?.visitor ?? '',
      room: first ? first.room.kind : '',
      finishedAt: c.finishedAt,
      lock: v.lockClean === null ? '' : v.lockClean ? 'clean after lock' : 'still leaks',
    });
  }
  rows.sort((a, b) => (a.verdict === 'UNSAFE' ? 0 : 1) - (b.verdict === 'UNSAFE' ? 0 : 1) || a.shop.localeCompare(b.shop));
  const count = (v: string) => rows.filter((r) => r.verdict === v).length;
  return {
    board: {
      generatedFrom: 'evidence/ (recomputed by twins verify)',
      shopsTested: rows.length,
      shopsReached: rows.filter((r) => r.verdict !== 'NOT_RUN').length,
      unsafe: count('UNSAFE'),
      safe: count('SAFE'),
      maybe: count('MAYBE'),
      notRun: count('NOT_RUN'),
      locksClean,
      locksTried,
      rows,
    },
    problems,
  };
}

export { sha };
