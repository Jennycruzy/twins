// The warden: the only computer in TWINS that holds a Sprites key.
// It forwards a short allowlist of Sprites API calls, and only for room Sprites:
//   read a room, list its checkpoints, restore one, read or set its network policy,
//   run `curl` against the room's own browser daemon, and read files under the room's evidence folder.
// Anything else is refused. Home reaches the warden through a Fly connector, so home holds no key either.
// The warden itself may only talk to api.sprites.dev (its own network policy).
import { createServer, type IncomingMessage } from 'node:http';
import { readFileSync } from 'node:fs';
import { createHash, timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.PORT ?? 8080);
const API = 'https://api.sprites.dev';
const KEY_FILE = process.env.WARDEN_KEY_FILE ?? '/home/sprite/.warden/sprites.token';
const GATE_FILE = process.env.WARDEN_GATE_FILE ?? '/home/sprite/.warden/gate.sha256';
const ROOM = /^twins-room(-\d+)?$/;
const ROOM_DATA = '/tmp/twins-room/';

export interface Decision {
  ok: boolean;
  why: string;
}

// Pure rule check, unit-tested.
export function allowed(method: string, url: URL): Decision {
  const m = url.pathname.match(/^\/v1\/sprites\/([^/]+)(\/.*)?$/);
  if (!m) return { ok: false, why: 'only /v1/sprites/<room>/... is forwarded' };
  const [, name, rest = ''] = m;
  if (!ROOM.test(name)) return { ok: false, why: `${name} is not a room` };
  if (method === 'GET' && rest === '') return { ok: true, why: 'read room' };
  if (method === 'GET' && rest === '/checkpoints') return { ok: true, why: 'list checkpoints' };
  if (method === 'POST' && /^\/checkpoints\/v\d+\/restore$/.test(rest)) return { ok: true, why: 'restore' };
  if ((method === 'GET' || method === 'POST') && rest === '/policy/network') return { ok: true, why: 'network policy' };
  if (method === 'POST' && rest === '/exec') {
    const cmd = url.searchParams.getAll('cmd');
    const target = cmd.find((c) => c.startsWith('http://'));
    if (cmd[0] !== 'curl' || !target || !target.startsWith('http://127.0.0.1:7070/')) return { ok: false, why: "exec only runs curl against the room's browser daemon" };
    if (cmd.some((c) => /^-o$|^--output|^-K$|^--config|^file:|^-T$|^--upload/.test(c))) return { ok: false, why: 'curl flag not allowed' };
    return { ok: true, why: 'drive room browser' };
  }
  if (method === 'GET' && (rest === '/fs/read' || rest === '/fs/list')) {
    const p = url.searchParams.get('path') ?? '';
    if (!p.startsWith(ROOM_DATA) || p.includes('..')) return { ok: false, why: 'files are readable only under the room evidence folder' };
    return { ok: true, why: 'read evidence' };
  }
  return { ok: false, why: `${method} ${rest || '/'} is not on the allowlist` };
}

function gateOk(req: IncomingMessage): boolean {
  const want = Buffer.from(readFileSync(GATE_FILE, 'utf8').trim(), 'hex');
  const got = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  const h = createHash('sha256').update(got).digest();
  return want.length === h.length && timingSafeEqual(want, h);
}

async function body(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const token = readFileSync(KEY_FILE, 'utf8').trim();
  createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://warden');
    const method = req.method ?? 'GET';
    const log = (code: number, why: string) => console.log(JSON.stringify({ t: new Date().toISOString(), method, path: url.pathname, code, why }));
    if (url.pathname === '/health') return res.end('{"ok":true}');
    if (!gateOk(req)) {
      log(401, 'gate');
      res.statusCode = 401;
      return res.end('{"error":"warden: not the home connector"}');
    }
    const d = allowed(method, url);
    if (!d.ok) {
      log(403, d.why);
      res.statusCode = 403;
      return res.end(JSON.stringify({ error: `warden: ${d.why}` }));
    }
    const b = method === 'POST' ? await body(req) : undefined;
    const up = await fetch(API + url.pathname + url.search, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(req.headers['content-type'] ? { 'content-type': String(req.headers['content-type']) } : {}) },
      body: b && b.length ? b : undefined,
      signal: AbortSignal.timeout(170_000),
    });
    log(up.status, d.why);
    res.statusCode = up.status;
    res.setHeader('content-type', up.headers.get('content-type') ?? 'application/octet-stream');
    res.end(Buffer.from(await up.arrayBuffer()));
  }).listen(PORT, '0.0.0.0', () => console.log(`warden on :${PORT}`));
}
