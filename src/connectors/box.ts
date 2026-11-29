// Box: every finished case is filed in the owner's Box under Twins/Cases/<shop>/<case>/, file for file,
// with the verdict and each file's hash in its description. The Box grant lives in the Fly gateway and
// only the home Sprite may use it; no Box token exists anywhere in TWINS.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { call, callJson } from './gateway.ts';

// Box or the gateway can answer with an HTML error page; read it as text so the status is what we report.
async function body(res: Response): Promise<any> {
  const t = await res.text();
  try { return t ? JSON.parse(t) : {}; } catch { return { error: `non-JSON reply (${res.status})`, text: t.slice(0, 120) }; }
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const MAX = 45 * 1024 * 1024; // the gateway forwards direct uploads up to 50 MiB in all

export const box = {
  async me(): Promise<{ id: string; space_used: number }> {
    return callJson('box', '/2.0/users/me?fields=id,space_used');
  },
  async folder(parent: string, name: string): Promise<string> {
    const res = await call('box', '/2.0/folders', { method: 'POST', json: { name, parent: { id: parent } } });
    const j: any = await body(res);
    if (res.status === 201) return String(j.id);
    if (res.status === 409) {
      const c = j.context_info?.conflicts;
      return String(Array.isArray(c) ? c[0]?.id : c?.id);
    }
    throw new Error(`box folder ${name} -> ${res.status}: ${JSON.stringify(j).slice(0, 200)}`);
  },
  async path(parts: string[]): Promise<string> {
    let id = '0';
    for (const p of parts) id = await box.folder(id, p);
    return id;
  },
  async upload(folderId: string, name: string, data: Buffer, description: string): Promise<string> {
    const form = () => {
      const fd = new FormData();
      fd.append('attributes', JSON.stringify({ name, parent: { id: folderId }, description: description.slice(0, 250) }));
      fd.append('file', new Blob([data]), name);
      return fd;
    };
    let res = await call('box', '/upload/files/content', { method: 'POST', body: form() });
    let j: any = await body(res);
    if (res.status === 409) {
      // Same name already filed: upload a new version of it.
      const id = String(j.context_info?.conflicts?.id ?? j.context_info?.conflicts?.[0]?.id);
      const fd = new FormData();
      fd.append('attributes', JSON.stringify({ name }));
      fd.append('file', new Blob([data]), name);
      res = await call('box', `/upload/files/${id}/content`, { method: 'POST', body: fd });
      j = await body(res);
      if (!res.ok) throw new Error(`box new version ${name} -> ${res.status}`);
      return String(j.entries?.[0]?.id ?? id);
    }
    if (!res.ok) throw new Error(`box upload ${name} -> ${res.status}: ${JSON.stringify(j).slice(0, 200)}`);
    return String(j.entries[0].id);
  },
  async download(id: string): Promise<Buffer> {
    const res = await call('box', `/2.0/files/${id}/content`, { redirect: 'follow' });
    if (!res.ok) throw new Error(`box download ${id} -> ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  },
};

export interface BoxRecord {
  folder: string;
  filedAt: string;
  files: Record<string, { id: string; sha256: string }>;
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

// File one case. Safe to repeat: files already filed with the same hash are skipped.
export async function fileCase(caseDir: string, shop: string, caseId: string, verdict: string): Promise<BoxRecord> {
  const recPath = join(caseDir, 'box.json');
  const rec: BoxRecord = existsSync(recPath) ? JSON.parse(readFileSync(recPath, 'utf8')) : { folder: '', filedAt: '', files: {} };
  const root = await box.path(['Twins', 'Cases', shop, caseId]);
  rec.folder = root;
  const folders = new Map<string, string>([['', root]]);
  for (const p of walk(caseDir).sort()) {
    const rel = relative(caseDir, p);
    if (rel === 'box.json') continue;
    const data = readFileSync(p);
    if (data.length > MAX) continue;
    const h = sha(data);
    if (rec.files[rel]?.sha256 === h) continue;
    const parts = rel.split('/');
    const name = parts.pop()!;
    let parent = root;
    for (let i = 0; i < parts.length; i++) {
      const key = parts.slice(0, i + 1).join('/');
      if (!folders.has(key)) folders.set(key, await box.folder(parent, parts[i]));
      parent = folders.get(key)!;
    }
    const id = await box.upload(parent, name, data, `TWINS ${shop} ${caseId} · ${verdict} · sha256 ${h}`);
    rec.files[rel] = { id, sha256: h };
    writeFileSync(recPath, JSON.stringify(rec, null, 1)); // progress kept, so a retry never re-uploads
  }
  rec.filedAt = new Date().toISOString();
  writeFileSync(recPath, JSON.stringify(rec, null, 1));
  return rec;
}

// Download every filed copy and compare it with the hash recorded when it was filed.
export async function checkBox(caseDir: string): Promise<{ checked: number; problems: string[] }> {
  const recPath = join(caseDir, 'box.json');
  if (!existsSync(recPath)) return { checked: 0, problems: [] };
  const rec: BoxRecord = JSON.parse(readFileSync(recPath, 'utf8'));
  const problems: string[] = [];
  let checked = 0;
  for (const [rel, f] of Object.entries(rec.files)) {
    const local = join(caseDir, rel);
    if (existsSync(local) && sha(readFileSync(local)) !== f.sha256) problems.push(`${rel}: local copy changed after filing`);
    const remote = await box.download(f.id).catch((e) => (problems.push(`${rel}: ${String(e).slice(0, 120)}`), null));
    if (remote && sha(remote) !== f.sha256) problems.push(`${rel}: Box copy does not match`);
    checked++;
  }
  return { checked, problems };
}
