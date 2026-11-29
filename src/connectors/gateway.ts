// Every outside service is reached through the Sprites connector gateway.
// No key lives in this code or in any Sprite: Fly signs the call from the calling Sprite.
// Outside a Sprite the gateway answers 401, so a local run fails loudly instead of faking.

export const GATEWAY = process.env.TWINS_GATEWAY ?? 'https://api.sprites.dev/v1/gateway';

export type Provider = 'ollama' | 'agentmail' | 'apify' | 'pinecone' | 'warden' | 'box';

interface Conn {
  provider: string; // gateway provider slug
  id: string; // connection id
}

let table: Partial<Record<Provider, Conn>> | null = null;

// Connections come from config (TWINS_CONN_<NAME>=slug/connection_id), or from the gateway's own list.
export async function connections(): Promise<Partial<Record<Provider, Conn>>> {
  if (table) return table;
  const t: Partial<Record<Provider, Conn>> = {};
  const names: Provider[] = ['ollama', 'agentmail', 'apify', 'pinecone', 'warden', 'box'];
  for (const n of names) {
    const v = process.env['TWINS_CONN_' + n.toUpperCase().replaceAll('-', '_')];
    if (v && v.includes('/')) {
      const [provider, id] = v.split('/');
      t[n] = { provider, id };
    }
  }
  table = t;
  return t;
}

export class NeedsSprite extends Error {}

export async function call(name: Provider, path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  const t = await connections();
  const c = t[name];
  if (!c) throw new NeedsSprite(`connector "${name}" is not set up (TWINS_CONN_${name.toUpperCase().replaceAll('-', '_')})`);
  const url = `${GATEWAY}/${c.provider}/${c.id}${path.startsWith('/') ? path : '/' + path}`;
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(init.json);
  }
  // The gateway sometimes answers 502/503 for a moment ("sprite lookup temporarily unavailable"); try again.
  let res = await fetch(url, { ...init, headers, body, signal: init.signal ?? AbortSignal.timeout(180_000) });
  for (let i = 1; i <= 4 && (res.status === 502 || res.status === 503); i++) {
    await new Promise((r) => setTimeout(r, 1500 * i));
    res = await fetch(url, { ...init, headers, body, signal: init.signal ?? AbortSignal.timeout(180_000) });
  }
  if (res.status === 401) throw new NeedsSprite(`connector "${name}" answered 401: connector calls only work from inside a Sprite`);
  return res;
}

export async function callJson<T = any>(name: Provider, path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const res = await call(name, path, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`${name} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

export async function listGateway(): Promise<unknown> {
  const res = await fetch(`${GATEWAY}/list`, { signal: AbortSignal.timeout(20_000) });
  return res.json();
}
