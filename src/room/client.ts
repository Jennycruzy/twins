// How home talks to a room. Two kinds:
//  - SpriteRoom: a real Fly Sprite. Clean start = checkpoint restore; lock = Sprite network policy.
//  - LocalRoom: a browser on this machine, for development and tests. Clean start = a brand new
//    browser profile; lock = the browser refusing those hosts. Evidence records which kind ran.
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sprites } from '../connectors/sprites.ts';

export interface RestoreResult {
  ms: number;
  how: string; // plain words for the step log
  checkpoint?: string;
}

export interface LockResult {
  how: string;
  rules: Array<Record<string, string>>;
}

export interface Room {
  name: string;
  kind: 'sprite' | 'local';
  restore(): Promise<RestoreResult>;
  lock(hosts: string[]): Promise<LockResult>;
  unlock(): Promise<LockResult>;
  act(path: string, body?: object): Promise<any>;
  fetchRun(run: string, dest: string): Promise<string[]>;
}

const here = dirname(fileURLToPath(import.meta.url));
const ROOM_OUT_IN_SPRITE = '/tmp/twins-room';

export class LocalRoom implements Room {
  name: string;
  kind = 'local' as const;
  port: number;
  out: string;
  proc: ChildProcess | null = null;
  blocked: string[] = [];
  env: Record<string, string>;

  constructor(name = 'local-room', port = 7070 + Math.floor(Math.random() * 500), out = '/tmp/twins-local-room', env: Record<string, string> = {}) {
    this.name = name;
    this.port = port;
    this.out = out;
    this.env = env;
  }

  async start(): Promise<void> {
    if (this.proc) return;
    this.proc = spawn(process.execPath, [join(here, 'roomd.ts')], {
      env: { ...process.env, ...this.env, ROOM_PORT: String(this.port), ROOM_OUT: this.out },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    for (let i = 0; i < 100; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${this.port}/health`);
        if (r.ok) return;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('local room did not start');
  }

  async stop(): Promise<void> {
    if (!this.proc) return;
    await this.act('/close').catch(() => {});
    this.proc.kill();
    this.proc = null;
  }

  async restore(): Promise<RestoreResult> {
    const t0 = performance.now();
    await this.stop();
    await this.start();
    return { ms: Math.round(performance.now() - t0), how: 'started a brand new browser profile (local room, no Sprite checkpoint)' };
  }

  async lock(hosts: string[]): Promise<LockResult> {
    this.blocked = [...new Set(hosts)];
    return { how: 'local browser refuses these hosts', rules: this.blocked.map((d) => ({ action: 'deny', domain: d })) };
  }

  async unlock(): Promise<LockResult> {
    this.blocked = [];
    return { how: 'local browser allows all hosts', rules: [] };
  }

  async act(path: string, body: object = {}): Promise<any> {
    await this.start();
    const b = path === '/open' ? { ...body, block: this.blocked } : body;
    const r = await fetch(`http://127.0.0.1:${this.port}${path}`, { method: 'POST', body: JSON.stringify(b), signal: AbortSignal.timeout(120_000) });
    return r.json();
  }

  async fetchRun(run: string, dest: string): Promise<string[]> {
    mkdirSync(dest, { recursive: true });
    cpSync(join(this.out, run), dest, { recursive: true });
    return [dest];
  }
}

export class SpriteRoom implements Room {
  name: string;
  kind = 'sprite' as const;
  clean: string; // id of the clean checkpoint
  rules: Array<Record<string, string>> = [{ action: 'allow', domain: '*' }];

  constructor(name: string, cleanCheckpoint: string) {
    this.name = name;
    this.clean = cleanCheckpoint;
  }

  async restore(): Promise<RestoreResult> {
    const { ms } = await sprites.restore(this.name, this.clean);
    // A restore also resets the network policy, so the current lock is set again straight after.
    await sprites.setPolicy(this.name, this.rules);
    // The environment restarts after restore; wait for the room daemon to answer again.
    const t0 = performance.now();
    for (let i = 0; i < 60; i++) {
      try {
        const h = JSON.parse(await sprites.exec(this.name, ['curl', '-s', 'http://127.0.0.1:7070/health']));
        if (h.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    return { ms, checkpoint: this.clean, how: `restored Sprite ${this.name} to clean checkpoint ${this.clean} in ${(ms / 1000).toFixed(1)} s (room ready ${((performance.now() - t0) / 1000).toFixed(1)} s later)` };
  }

  async lock(hosts: string[]): Promise<LockResult> {
    const rules = [...new Set(hosts)].map((d) => ({ action: 'deny', domain: d }));
    rules.push({ action: 'allow', domain: '*' });
    await sprites.setPolicy(this.name, rules);
    this.rules = rules;
    return { how: `set Sprite ${this.name} network policy: deny ${hosts.length} hosts`, rules };
  }

  async unlock(): Promise<LockResult> {
    this.rules = [{ action: 'allow', domain: '*' }];
    await sprites.setPolicy(this.name, this.rules);
    return { how: `set Sprite ${this.name} network policy: allow all`, rules: [{ action: 'allow', domain: '*' }] };
  }

  async act(path: string, body: object = {}): Promise<any> {
    const out = await sprites.exec(this.name, ['curl', '-s', '-m', '110', '-X', 'POST', `http://127.0.0.1:7070${path}`, '--data-binary', '@-'], JSON.stringify(body));
    return JSON.parse(out);
  }

  async fetchRun(run: string, dest: string): Promise<string[]> {
    const base = `${ROOM_OUT_IN_SPRITE}/${run}`;
    const got: string[] = [];
    const walk = async (rel: string) => {
      const listing = await sprites.list(this.name, `${base}${rel}`);
      const entries: any[] = Array.isArray(listing?.entries) ? listing.entries : []; // an empty folder lists as null
      for (const e of entries) {
        const n = e.name ?? e.path?.split('/').pop();
        if (!n) continue;
        const isDir = e.type === 'directory' || e.is_dir || e.isDir;
        if (isDir) await walk(`${rel}/${n}`);
        else {
          const buf = await sprites.read(this.name, `${base}${rel}/${n}`);
          mkdirSync(join(dest, rel), { recursive: true });
          writeFileSync(join(dest, rel, n), buf);
          got.push(`${rel}/${n}`);
        }
      }
    };
    await walk('');
    return got;
  }
}
