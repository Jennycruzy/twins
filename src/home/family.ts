// The family view of the evidence: every twin is one of Mira's sisters, known to exactly one shop.
// Everything here is counted from the case files; nothing is typed in.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildBoard, loadCases, EVIDENCE } from '../evidence.ts';

export interface Sister {
  n: number; // sister number, in the order the sisters were born
  name: string;
  shop: string;
  case: string;
  state: 'buried' | 'living' | 'turned-away';
  givenTo: string[]; // companies that got her address (buried sisters)
  clicked: string; // what she clicked on the cookie banner
  born: string; // when she first visited
  deaths: number; // times her sealed computer was wiped back to the clean checkpoint
  letter?: { to: string; sent: boolean };
  replies: Array<{ t: string; answer: string; subject: string }>;
  ghost?: { due: string; why: string }; // the re-check the agent set for itself
  inBox: number; // files of this case filed in the owner's Box
  lock: string;
  ownWords?: { quotes: Array<{ text: string; url: string; about: string }>; notNamed: string[] };
  restoreMs?: number; // how long Fly took to wipe her computer back to the clean checkpoint
  lockedHosts?: string[];
}

const lines = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const read = (p: string, d: any) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);

// A promise about the GPC signal only counts against a shop once a sister really sent GPC there.
function ownWordsFor(dir: string, runs: string[]) {
  const w = read(join(dir, 'ownwords.json'), undefined);
  if (!w) return undefined;
  const sentGpc = runs.some((r) => read(join(dir, r, 'run.json'), {}).consent === 'gpc');
  return { ...w, quotes: (w.quotes ?? []).filter((q: any) => q.about !== 'gpc' || sentGpc) };
}

export function family(root = EVIDENCE) {
  const all = loadCases(root);
  const { board } = buildBoard(root);
  // Sister numbers follow the order the twin addresses first appear.
  const order = new Map<string, number>();
  for (const { c } of all) if (c.twin.email && !order.has(c.twin.email)) order.set(c.twin.email, order.size + 1);
  let deaths = 0;
  let letters = 0;
  let replies = 0;
  let ghosts = 0;
  let inBox = 0;
  for (const { dir } of all) {
    deaths += lines(join(dir, 'steps.jsonl')).filter((s) => s.tool === 'room_restore' && !/^failed/.test(String(s.result))).length;
    const o = read(join(dir, 'outcome.json'), {});
    letters += (o.letters ?? []).filter((l: any) => l.sent).length;
    ghosts += (o.reminders ?? []).length;
    replies += lines(join(dir, 'replies.jsonl')).length;
    inBox += Object.keys(read(join(dir, 'box.json'), { files: {} }).files).length;
  }
  const sisters: Sister[] = board.rows.map((r) => {
    const x = all.find(({ c }) => c.shop === r.shop && c.case === r.case)!;
    const dir = x.dir;
    const o = read(join(dir, 'outcome.json'), {});
    const rem = (o.reminders ?? [])[0];
    const firstVisit = all.filter(({ c }) => c.shop === r.shop).map(({ c }) => c.finishedAt).sort()[0];
    const letter = (o.letters ?? [])[0];
    return {
      n: order.get(x.c.twin.email) ?? 0,
      name: x.c.twin.name || 'Mira',
      shop: r.shop,
      case: r.case,
      state: r.verdict === 'UNSAFE' ? 'buried' : r.verdict === 'NOT_RUN' ? 'turned-away' : 'living',
      givenTo: r.confirmed,
      clicked: r.consent,
      born: firstVisit,
      deaths: lines(join(dir, 'steps.jsonl')).filter((s) => s.tool === 'room_restore' && !/^failed/.test(String(s.result))).length,
      letter: letter ? { to: letter.to, sent: Boolean(letter.sent) } : undefined,
      replies: lines(join(dir, 'replies.jsonl')).map((y) => ({ t: y.t, answer: y.answer, subject: y.subject })),
      ghost: rem ? { due: new Date(Date.parse(x.c.finishedAt) + Number(rem.days) * 86400_000).toISOString(), why: String(rem.why) } : undefined,
      inBox: Object.keys(read(join(dir, 'box.json'), { files: {} }).files).length,
      lock: r.lock,
      ownWords: ownWordsFor(dir, x.c.runs),
      restoreMs: read(join(dir, x.c.runs[0] ?? 'run-1', 'run.json'), { room: {} }).room?.restoreMs,
      lockedHosts: x.c.lock?.hosts,
    };
  });
  sisters.sort((a, b) => (a.state === b.state ? a.n - b.n : a.state === 'buried' ? -1 : b.state === 'buried' ? 1 : a.state === 'living' ? -1 : 1));
  const sealed = read(join(root, '_sealed.json'), null);
  return {
    sealed,
    sisters,
    totals: { sisters: order.size, deaths, letters, replies, ghosts, inBox, shops: board.shopsTested, buried: board.unsafe, living: board.safe, locksClean: board.locksClean, locksTried: board.locksTried },
  };
}

// Re-checks the agent set for itself that are due now and not yet done.
export function dueGhosts(now = Date.now(), root = EVIDENCE): Array<{ shop: string; case: string; why: string }> {
  const out: Array<{ shop: string; case: string; why: string }> = [];
  const latest = new Map<string, { dir: string; c: any }>();
  for (const x of loadCases(root)) latest.set(x.c.shop, x);
  for (const { dir, c } of latest.values()) {
    const o = read(join(dir, 'outcome.json'), {});
    for (const r of o.reminders ?? []) {
      if (Date.parse(c.finishedAt) + Number(r.days) * 86400_000 <= now) out.push({ shop: c.shop, case: c.case, why: String(r.why) });
    }
  }
  return out;
}
