// Sprites API: checkpoint, restore, network policy, exec, files.
// From the home Sprite every call goes through the "warden" connector: the warden Sprite holds the
// only Sprites key and forwards a short allowlist of room operations (src/warden/warden.ts).


// From the builder's own machine (setup only) it can use SPRITES_TOKEN directly.
import { spawn } from 'node:child_process';
import { call } from './gateway.ts';

const DIRECT = process.env.SPRITES_TOKEN ? (process.env.SPRITES_API_URL ?? 'https://api.sprites.dev') : '';

// Setup and development from the builder's own machine: borrow the logged-in `sprite` CLI.
function viaCli(path: string, init: RequestInit & { json?: unknown }): Promise<Response> {
  return new Promise((resolve, reject) => {
    const args = ['api', '-o', process.env.TWINS_SPRITE_CLI_ORG ?? '', path, '--', '-s', '-X', String(init.method ?? 'GET'), '-w', '\n%{http_code}'];
    let body: string | Buffer | undefined;
    if (init.json !== undefined) {
      body = JSON.stringify(init.json);
      args.push('-H', 'content-type: application/json');
    } else if (typeof init.body === 'string' || Buffer.isBuffer(init.body)) {
      body = init.body as string | Buffer;
      args.push('-H', 'content-type: application/octet-stream');
    }
    if (body !== undefined) args.push('--data-binary', '@-');
    const p = spawn('sprite', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    p.stdout.on('data', (d) => out.push(d));
    p.on('error', reject);
    p.on('close', () => {
      const all = Buffer.concat(out);
      const nl = all.lastIndexOf(10);
      const code = Number(all.subarray(nl + 1).toString().trim()) || 500;
      resolve(new Response(code === 204 ? null : all.subarray(0, nl), { status: code }));
    });
    if (body !== undefined) p.stdin.end(body);
    else p.stdin.end();
  });
}

// Fly sometimes answers 503 "sprite_start_unavailable" for a moment; try again before giving up.
async function req(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  let res = await req1(path, init);
  for (let i = 1; i <= 4 && (res.status === 503 || res.status === 502); i++) {
    await new Promise((r) => setTimeout(r, 1500 * i));
    res = await req1(path, init);
  }
  return res;
}

async function req1(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  if (process.env.TWINS_SPRITE_CLI_ORG) return viaCli(path, init);
  if (DIRECT) {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${process.env.SPRITES_TOKEN}`);
    let body = init.body;
    if (init.json !== undefined) {
      headers.set('content-type', 'application/json');
      body = JSON.stringify(init.json);
    }
    return fetch(DIRECT + path, { ...init, headers, body, signal: init.signal ?? AbortSignal.timeout(180_000) });
  }
  return call('warden', path, init);
}

async function ok(res: Response, what: string): Promise<string> {
  const t = await res.text();
  if (!res.ok) throw new Error(`sprites ${what} -> ${res.status}: ${t.slice(0, 300)}`);
  return t;
}

function ndjson(t: string): any[] {
  return t
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return { raw: l };
      }
    });
}

// HTTP exec streams frames: 0x01 stdout, 0x02 stderr, 0x03 then one exit-code byte.
export function parseExec(raw: string): { stdout: string; stderr: string; code: number } {
  let stdout = '';
  let stderr = '';
  let code = 0;
  let mode = 1;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c === 1 || c === 2) {
      mode = c;
      continue;
    }
    if (c === 3) {
      code = raw.charCodeAt(i + 1) || 0;
      i++;
      continue;
    }
    if (mode === 1) stdout += raw[i];
    else stderr += raw[i];
  }
  return { stdout, stderr, code };
}

export const sprites = {
  async get(name: string): Promise<any> {
    return JSON.parse(await ok(await req(`/v1/sprites/${name}`), 'get'));
  },
  async create(name: string, auth: 'sprite' | 'public' = 'sprite'): Promise<any> {
    return JSON.parse(await ok(await req('/v1/sprites', { method: 'POST', json: { name, url_settings: { auth } } }), 'create'));
  },
  async setUrlAuth(name: string, auth: 'sprite' | 'public'): Promise<any> {
    return JSON.parse(await ok(await req(`/v1/sprites/${name}`, { method: 'PUT', json: { url_settings: { auth } } }), 'url'));
  },
  async checkpoint(name: string, comment: string): Promise<any[]> {
    return ndjson(await ok(await req(`/v1/sprites/${name}/checkpoint`, { method: 'POST', json: { comment } }), 'checkpoint'));
  },
  async checkpoints(name: string): Promise<any[]> {
    const t = await ok(await req(`/v1/sprites/${name}/checkpoints`), 'checkpoints');
    const j = JSON.parse(t);
    return Array.isArray(j) ? j : (j.checkpoints ?? []);
  },
  // A restore normally takes ~5 s. The API sometimes drops one, so each try gets 60 s and there are 3 tries.
  async restore(name: string, id: string, tries = 3): Promise<{ events: any[]; ms: number }> {
    for (let i = 1; ; i++) {
      const t0 = performance.now();
      try {
        const events = ndjson(await ok(await req(`/v1/sprites/${name}/checkpoints/${id}/restore`, { method: 'POST', signal: AbortSignal.timeout(60_000) }), 'restore'));
        return { events, ms: Math.round(performance.now() - t0) };
      } catch (e) {
        if (i >= tries) throw e;
        await new Promise((r) => setTimeout(r, 3000 * i));
      }
    }
  },
  async getPolicy(name: string): Promise<any> {
    return JSON.parse(await ok(await req(`/v1/sprites/${name}/policy/network`), 'policy get'));
  },
  async setPolicy(name: string, rules: Array<Record<string, string>>): Promise<any> {
    const t = await ok(await req(`/v1/sprites/${name}/policy/network`, { method: 'POST', json: { rules } }), 'policy set');
    return t ? JSON.parse(t) : {};
  },
  // Non-TTY exec over plain HTTP; stdin carries the request body for the room daemon.
  async exec(name: string, cmd: string[], stdin?: string): Promise<string> {
    const q = new URLSearchParams();
    for (const c of cmd) q.append('cmd', c);
    if (stdin !== undefined) q.set('stdin', 'true');
    const res = await req(`/v1/sprites/${name}/exec?${q}`, {
      method: 'POST',
      body: stdin,
      headers: stdin !== undefined ? { 'content-type': 'application/octet-stream' } : undefined,
    });
    return parseExec(await ok(res, 'exec')).stdout;
  },
  async read(name: string, path: string): Promise<Buffer> {
    const res = await req(`/v1/sprites/${name}/fs/read?${new URLSearchParams({ path })}`);
    if (!res.ok) throw new Error(`sprites read ${path} -> ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  },
  async list(name: string, path: string): Promise<any> {
    return JSON.parse(await ok(await req(`/v1/sprites/${name}/fs/list?${new URLSearchParams({ path })}`), 'list'));
  },
  async write(name: string, path: string, data: Buffer | string): Promise<void> {
    await ok(await req(`/v1/sprites/${name}/fs/write?${new URLSearchParams({ path, mkdir: 'true' })}`, { method: 'PUT', body: data, headers: { 'content-type': 'application/octet-stream' } }), 'write');
  },
  async putService(name: string, svc: string, spec: { cmd: string; args: string[]; needs?: string[]; dir?: string; env?: Record<string, string>; http_port?: number | null }): Promise<any> {
    const t = await ok(await req(`/v1/sprites/${name}/services/${svc}`, { method: 'PUT', json: { needs: [], ...spec } }), 'service');
    return t ? ndjson(t) : [];
  },
  async startService(name: string, svc: string): Promise<void> {
    await ok(await req(`/v1/sprites/${name}/services/${svc}/start`, { method: 'POST' }), 'service start');
  },
};
