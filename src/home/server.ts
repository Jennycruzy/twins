// Home: the agent's always-on Sprite. Serves the Twin Room and Leak Board, takes goals from
// the page and from email, streams every agent step live, and keeps the evidence.
import '../config.ts';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, normalize, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Agent, type Step } from '../agent/agent.ts';
import { OllamaModel, budgetLeft } from '../connectors/ollama.ts';
import { LocalRoom, SpriteRoom, type Room } from '../room/client.ts';
import { buildBoard, loadCases, classifyRunDir, EVIDENCE } from '../evidence.ts';
import { handleInbound, startPolling, pollOnce } from './mailroom.ts';
import { fileCase } from '../connectors/box.ts';
import { family, dueGhosts } from './family.ts';
import { findOwnWords } from '../ownwords.ts';
import { obituary } from '../obituary.ts';
import { sprites } from '../connectors/sprites.ts';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = join(here, '..', '..', 'web');
const PORT = Number(process.env.PORT ?? 8080);

// Rooms: TWINS_ROOMS="twins-room:<checkpoint>,twins-room-2:<checkpoint>" on Fly; "local" on a dev machine.
function makeRooms(): Room[] {
  const spec = process.env.TWINS_ROOMS ?? 'local';
  if (spec === 'local') return [new LocalRoom('local-room', 7070)];
  return spec.split(',').map((x) => {
    const [name, cp] = x.split(':');
    return new SpriteRoom(name, cp);
  });
}

const rooms = makeRooms();
const busy = new Set<string>();
interface Live {
  id: string;
  shop: string;
  goal: string;
  room: string;
  steps: Step[];
  said: string[];
  done: boolean;
  caseId?: string;
  error?: string;
  listeners: Set<ServerResponse>;
}
const live = new Map<string, Live>();
const queue: Array<() => void> = [];

function freeRoom(): Room | null {
  return rooms.find((r) => !busy.has(r.name)) ?? null;
}

function send(l: Live, event: string, data: unknown) {
  for (const res of l.listeners) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

const recentByIp = new Map<string, number[]>();
function rateOk(ip: string): boolean {
  const now = Date.now();
  const list = (recentByIp.get(ip) ?? []).filter((t) => now - t < 3600_000);
  if (list.length >= 6) return false;
  list.push(now);
  recentByIp.set(ip, list);
  return true;
}

export function normaliseShop(input: string): string | null {
  let s = input.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) return null;
    if (/^(localhost|.*\.local|.*\.internal|.*\.sprites\.app|.*fly\.dev)$/i.test(u.hostname)) return null;
    return `https://${u.hostname}/`; // homepages only
  } catch {
    return null;
  }
}

export function startGoal(shopUrl: string, goal: string, onSay?: (t: string) => void, background = false, gpc = false): Live {
  const id = Math.random().toString(36).slice(2, 10);
  const l: Live = { id, shop: new URL(shopUrl).hostname, goal, room: '', steps: [], said: [], done: false, listeners: new Set() };
  live.set(id, l);
  const go = async () => {
    const room = freeRoom();
    if (!room) {
      // People waiting on the page go first; the board sweep fills the gaps.
      if (background) queue.push(go);
      else queue.unshift(go);
      send(l, 'queued', { position: queue.length });
      return;
    }
    busy.add(room.name);
    l.room = room.name;
    send(l, 'room', { room: room.name, kind: room.kind });
    try {
      const agent = new Agent({
        model: new OllamaModel(),
        room,
        shopUrl,
        goal,
        gpc,
        visitor: process.env.TWINS_VISITOR ?? 'IE (EU)',
        sendLetters: process.env.TWINS_SEND_LETTERS === '1',
        localTwin: process.env.TWINS_LOCAL_TWIN === '1',
        onStep: (s) => {
          l.steps.push(s);
          send(l, 'step', s);
        },
        onSay: (t) => {
          l.said.push(t);
          send(l, 'say', { text: t });
          onSay?.(t);
        },
      });
      l.caseId = agent.caseId;
      send(l, 'case', { case: agent.caseId, shop: agent.shop });
      const c = await agent.run();
      send(l, 'verdict', { verdict: c.verdict, twin: c.twin, lock: c.lock, case: c.case, shop: c.shop });
      // The shop's own policy sentence the capture contradicts, then a copy of the whole case to Box.
      const own = c.verdict.verdict === 'UNSAFE' ? findOwnWords(c.shop, agent.dir).catch((e) => console.error('own words', String(e).slice(0, 200))) : Promise.resolve();
      if (process.env.TWINS_CONN_BOX) {
        own.then(() => fileCase(agent.dir, c.shop, c.case, c.verdict.verdict))
          .then((r) => send(l, 'box', { folder: r.folder, files: Object.keys(r.files).length }))
          .catch((e) => console.error('box', String(e).slice(0, 300)));
      }
    } catch (e) {
      l.error = String((e as Error).message ?? e);
      console.error(JSON.stringify({ run: l.shop, case: l.caseId, error: l.error.slice(0, 500) }));
      send(l, 'error', { error: l.error });
    } finally {
      await room.unlock().catch(() => {});
      busy.delete(room.name);
      l.done = true;
      send(l, 'end', {});
      for (const r of l.listeners) r.end();
      queue.shift()?.();
    }
  };
  go();
  return l;
}

async function body(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const t = Buffer.concat(chunks).toString('utf8');
  if (!t) return {};
  if ((req.headers['content-type'] ?? '').includes('json')) return JSON.parse(t);
  return Object.fromEntries(new URLSearchParams(t));
}

const TYPES: Record<string, string> = { '.mp4': 'video/mp4', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.jsonl': 'text/plain; charset=utf-8' };

function file(res: ServerResponse, p: string) {
  if (!existsSync(p) || !statSync(p).isFile()) {
    res.statusCode = 404;
    res.end('not found');
    return;
  }
  res.setHeader('content-type', TYPES[extname(p)] ?? 'application/octet-stream');
  res.end(readFileSync(p));
}

function json(res: ServerResponse, x: unknown, code = 200) {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(x));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const p = url.pathname;
  try {
    if (req.method === 'POST' && p === '/api/check') {
      const b = await body(req);
      const shop = normaliseShop(String(b.shop ?? ''));
      if (!shop) return json(res, { error: "That doesn't look like a shop's website. Try something like allbirds.com" }, 400);
      const ip = String(req.headers['fly-client-ip'] ?? req.headers['x-forwarded-for'] ?? req.socket.remoteAddress);
      if (!rateOk(ip)) return json(res, { error: 'You have sent six twins this hour. Try again later.' }, 429);
      // The last of the model credit is kept for the owner's own checks, so a busy day never leaves her without one.
      if (budgetLeft().calls < Number(process.env.TWINS_PUBLIC_FLOOR ?? 130)) return json(res, { error: 'The sisters are resting: today\'s model credit is used up. Every finished visit is on the Leak Board, and each case page replays one in a minute.' }, 503);
      // The sister's browser can also send the Global Privacy Control signal ("do not sell or share").
      const gpc = b.gpc === true;
      const l = startGoal(shop, `Is it safe to sign up to ${new URL(shop).hostname}? Protect me there.${gpc ? ' My browser sends the Global Privacy Control signal (do not sell or share); refuse cookies as usual too.' : ''}`, undefined, false, gpc);
      return json(res, { id: l.id });
    }
    if (p.startsWith('/api/live/')) {
      const l = live.get(p.split('/')[3]);
      if (!l) return json(res, { error: 'not found' }, 404);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(`event: hello\ndata: ${JSON.stringify({ shop: l.shop, goal: l.goal, room: l.room, case: l.caseId, steps: l.steps, said: l.said, done: l.done, error: l.error })}\n\n`);
      if (l.done) return res.end();
      l.listeners.add(res);
      req.on('close', () => l.listeners.delete(res));
      return;
    }
    if (p === '/api/family') return json(res, family());
    if (p === '/api/timings') return json(res, timings());
    // Ask before you sign up: the latest finished visit to this shop, and the sister's address to use there.
    if (p === '/api/lookup') {
      const shopUrl = normaliseShop(String(url.searchParams.get('shop') ?? ''));
      if (!shopUrl) return json(res, { error: "That doesn't look like a shop's website. Try something like allbirds.com" }, 400);
      const host = new URL(shopUrl).hostname.replace(/^www\./, '');
      const row = buildBoard().board.rows.find((r) => r.shop === host);
      if (!row) return json(res, { shop: host, known: false });
      const m = family().sisters.find((x) => x.case === row.case);
      const c = loadCases().find((x) => x.c.shop === host && x.c.case === row.case)?.c;
      return json(res, { shop: host, known: true, verdict: row.verdict, confirmed: row.confirmed, consent: row.consent, lock: row.lock, case: row.case, finishedAt: row.finishedAt, sister: m ? { name: m.name, n: m.n, state: m.state } : null, address: c?.twin.email ?? '' });
    }
    // A Sprite sleeps when nobody calls it, and its timers sleep with it. An outside clock calls this
    // once an hour: due re-checks start and new mail is read. "busy" tells the clock to keep calling
    // until the work is finished, so the Sprite stays awake only while there is work.
    if (p === '/api/tick') {
      const due = process.env.TWINS_GHOSTS === 'off' ? 0 : dueGhosts().length;
      if (due && !ghostsBusy) { ghostsBusy = true; ghosts().catch((e) => console.error('ghosts', e)).finally(() => { ghostsBusy = false; }); }
      const inboxes = [process.env.TWINS_FRONT_INBOX, process.env.TWINS_TWIN_INBOX].filter((x): x is string => Boolean(x));
      if (inboxes.length) pollOnce(inboxes).catch((e) => console.error('tick mail', String(e).slice(0, 200)));
      return json(res, { due, busy: busy.size > 0 || queue.length > 0 || ghostsBusy });
    }
    if (p.startsWith('/api/obituary/')) {
      const [, , , shop, id] = p.split('/');
      const d = join(EVIDENCE, shop ?? '', id ?? '');
      if (!shop || !id || !existsSync(join(d, 'case.json'))) return json(res, { error: 'not found' }, 404);
      const n = family().sisters.find((m) => m.case === id)?.n ?? 0;
      return json(res, { text: obituary(d, n, `${process.env.TWINS_PUBLIC_URL ?? ''}/case/${shop}/${id}`) });
    }
    if (p === '/api/board') {
      const { board, problems } = buildBoard();
      return json(res, { board, verified: problems.length === 0, problems });
    }
    if (p.startsWith('/api/case/')) {
      const [, , , shop, id] = p.split('/');
      const d = join(EVIDENCE, shop, id);
      if (!existsSync(join(d, 'case.json'))) return json(res, { error: 'not found' }, 404);
      const c = JSON.parse(readFileSync(join(d, 'case.json'), 'utf8'));
      const steps = existsSync(join(d, 'steps.jsonl')) ? readFileSync(join(d, 'steps.jsonl'), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x)) : [];
      const outcome = existsSync(join(d, 'outcome.json')) ? JSON.parse(readFileSync(join(d, 'outcome.json'), 'utf8')) : {};
      const runs: Record<string, unknown> = {};
      for (const r of [...c.runs, ...c.lockRuns]) {
        const rd = join(d, r);
        runs[r] = {
          meta: JSON.parse(readFileSync(join(rd, 'run.json'), 'utf8')),
          capture: existsSync(join(rd, 'capture.jsonl')) ? readFileSync(join(rd, 'capture.jsonl'), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x)) : [],
          dns: existsSync(join(rd, 'dns.json')) ? JSON.parse(readFileSync(join(rd, 'dns.json'), 'utf8')) : {},
          screens: existsSync(join(rd, 'screens')) ? readdirSync(join(rd, 'screens')).sort() : [],
          // Who each host really is, by the same fixed rules verify uses (for the replay).
          recipients: (() => { try { return classifyRunDir(rd).cls.recipients.map((x) => ({ company: x.company, hosts: x.hosts, leak: x.leak, beforeSubmit: x.beforeSubmit })); } catch { return []; } })(),
        };
      }
      const { email, ...twin } = c.twin;
      return json(res, { ...c, twin: { ...twin, email }, steps, outcome, runs });
    }
    if (p === '/api/cases') return json(res, loadCases().map(({ c }) => ({ shop: c.shop, case: c.case, verdict: c.verdict.verdict, finishedAt: c.finishedAt })));
    if (p === '/hooks/agentmail' && req.method === 'POST') {
      const b = await body(req);
      json(res, { ok: true });
      handleInbound(b).catch((e) => console.error('inbound', e));
      return;
    }
    if (p.startsWith('/evidence/')) {
      const rel = normalize(decodeURIComponent(p.slice('/evidence/'.length)));
      if (rel.startsWith('..')) return json(res, { error: 'no' }, 400);
      return file(res, join(EVIDENCE, rel));
    }
    if (p.startsWith('/live-shot/')) {
      // A screenshot from a visit still in progress (local rooms write them on this machine).
      const [, , runId, name] = p.split('/');
      if (!/^[\w.-]+$/.test(runId) || !/^[\w.-]+\.jpg$/.test(name)) return json(res, { error: 'no' }, 400);
      const room = rooms.find((r) => r.name === url.searchParams.get('room')) ?? rooms[0];
      if (room.kind === 'local') return file(res, join('/tmp/twins-local-room', runId, 'screens', name));
      try {
        const buf = await sprites.read(room.name, `/tmp/twins-room/${runId}/screens/${name}`);
        res.setHeader('content-type', 'image/jpeg');
        res.setHeader('cache-control', 'max-age=3600');
        return res.end(buf);
      } catch {
        res.statusCode = 404;
        return res.end();
      }
    }
    const page = p === '/' ? 'index.html' : p === '/room' ? 'room.html' : p === '/ask' ? 'ask.html' : p === '/board' ? 'board.html' : p.startsWith('/case/') ? 'case.html' : p.slice(1);
    const fp = join(WEB, normalize(page));
    if (!fp.startsWith(WEB)) return json(res, { error: 'no' }, 400);
    return file(res, fp);
  } catch (e) {
    json(res, { error: String((e as Error).message ?? e) }, 500);
  }
});

// The board sweep: the agent works through the shop lists by itself, re-testing nothing it checked
// in the last TWINS_SWEEP_SKIP_HOURS. Started by TWINS_SWEEP_LISTS="shops/us-dtc.txt,shops/eu-uk.txt".
// Case folders are named by start time: 20261129T053643-c016.
function triedAt(id: string): number {
  const m = id.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : 0;
}

// The agent's own re-checks ("come back in 7 days"). Each one runs once: any later attempt at that shop,
// finished or not, counts as done. They spend from the same limit and never touch the reserve.
// Measured Fly numbers from every saved visit: how long a clean restore took, how long the lock took to set,
// and how long a whole check took.
function timings() {
  const restores: number[] = [], locks: number[] = [], checks: number[] = [];
  for (const { dir, c } of loadCases()) {
    for (const r of [...c.runs, ...c.lockRuns]) {
      try { const m = JSON.parse(readFileSync(join(dir, r, 'run.json'), 'utf8')); if (m.room?.kind === 'sprite' && m.room.restoreMs > 0) restores.push(m.room.restoreMs); } catch {}
    }
    const p = join(dir, 'steps.jsonl');
    if (!existsSync(p)) continue;
    const steps = readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    for (const st of steps) if (st.tool === 'lock' && /network policy/.test(String(st.result))) locks.push(st.ms);
    if (steps.length > 1 && steps.some((st) => st.tool === 'done')) checks.push(Date.parse(steps[steps.length - 1].t) - Date.parse(steps[0].t));
  }
  const q = (xs: number[]) => {
    const v = [...xs].sort((a, b) => a - b);
    return v.length ? { n: v.length, fastest: v[0], median: v[Math.floor(v.length / 2)], slowest: v[v.length - 1] } : { n: 0 };
  };
  return { restore: q(restores), lock: q(locks), check: q(checks) };
}

let ghostsBusy = false;
async function ghosts() {
  for (const g of dueGhosts()) {
    const tries = existsSync(join(EVIDENCE, g.shop)) ? readdirSync(join(EVIDENCE, g.shop)).map(triedAt) : [];
    if (tries.some((t) => t > triedAt(g.case))) continue;
    if (budgetLeft().calls <= Number(process.env.TWINS_RESERVE_CALLS ?? 0) + 60) return;
    const url = normaliseShop(g.shop);
    if (!url) continue;
    const l = startGoal(url, `You set yourself a reminder to come back to ${g.shop}: ${g.why}. Check it again and tell the owner what changed.`, undefined, true);
    while (!l.done) await new Promise((r) => setTimeout(r, 5000));
    console.log(JSON.stringify({ ghost: g.shop, case: l.caseId, error: l.error ?? '' }));
  }
}

async function sweep(lists: string[]) {
  const skip = Number(process.env.TWINS_SWEEP_SKIP_HOURS ?? 20) * 3600_000;
  const shops = lists.flatMap((f) => readFileSync(join(here, '..', '..', f), 'utf8').split('\n').map((x) => x.trim()).filter((x) => x && !x.startsWith('#')));
  for (const sh of shops) {
    const url = normaliseShop(sh);
    if (!url) continue;
    const host = new URL(url).hostname.replace(/^www\./, '');
    // Any attempt counts, finished or not, so a restart never pays for the same shop twice.
    const tries = existsSync(join(EVIDENCE, host)) ? readdirSync(join(EVIDENCE, host)).map(triedAt).filter((t) => t > 0) : [];
    if (tries.length && Date.now() - Math.max(...tries) < skip) continue;
    // Money kept back for recording and judge runs is never spent by the sweep.
    const reserve = Number(process.env.TWINS_RESERVE_CALLS ?? 0);
    if (budgetLeft().calls <= reserve + 60) {
      console.log(JSON.stringify({ sweep: 'stopped', why: `only the reserve is left (${budgetLeft().calls} calls)` }));
      return;
    }
    const l = startGoal(url, `Check ${host} for the Leak Board: is it safe to sign up?`, undefined, true);
    while (!l.done) await new Promise((r) => setTimeout(r, 5000));
    console.log(JSON.stringify({ sweep: host, case: l.caseId, error: l.error ?? '' }));
    // No model, no agent: stop instead of marking the rest of the list as failed.
    if (/\b402\b|usage credits|spending limit/i.test(l.error ?? '')) {
      console.log(JSON.stringify({ sweep: 'stopped', why: 'the model connector is out of credit' }));
      return;
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const inboxes = [process.env.TWINS_FRONT_INBOX, process.env.TWINS_TWIN_INBOX].filter((x): x is string => Boolean(x));
  if (inboxes.length) startPolling(inboxes);
  if (process.env.TWINS_GHOSTS !== 'off') setInterval(() => { if (ghostsBusy) return; ghostsBusy = true; ghosts().catch((e) => console.error('ghosts', e)).finally(() => { ghostsBusy = false; }); }, 3600_000);
  if (process.env.TWINS_SWEEP_LISTS) setTimeout(() => sweep(process.env.TWINS_SWEEP_LISTS!.split(',')).catch((e) => console.error('sweep', e)), 5000);
  server.listen(PORT, '0.0.0.0', () => console.log(`TWINS home on :${PORT} (rooms: ${rooms.map((r) => `${r.name}/${r.kind}`).join(', ')})`));
}

export { server };
