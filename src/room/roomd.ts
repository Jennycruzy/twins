// The room: a sealed browser the agent drives one action at a time.
// The recorder starts before the page loads and writes every request that carries the
// twin's email. The agent can look, click, type and press keys; it cannot touch the log.
//
// Runs inside the room Sprite as a service on 127.0.0.1. Home reaches it through
// `sprite exec ... curl`, so the room needs no secrets and no open port.
import { createServer, type IncomingMessage } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdirSync, appendFileSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page, type Request } from 'playwright-core';
import { needlesFor, findNeedle, type Needle } from '../needles.ts';
import type { Phase } from '../classify.ts';

const PORT = Number(process.env.ROOM_PORT ?? 7070);
const OUT = process.env.ROOM_OUT ?? '/tmp/twins-room';
const VISITOR_TZ = process.env.ROOM_TZ ?? 'Europe/Dublin';
const HOST_RULES = process.env.ROOM_HOST_RULES ?? ''; // tests map fixture hosts to 127.0.0.1

interface Session {
  id: string;
  dir: string;
  email: string;
  needles: Needle[];
  phase: Phase;
  seq: number;
  prev: string; // hash chain over capture lines
  sealed?: boolean; // set when the visit is captured: nothing is added after its head is reported
  browser: Browser;
  ctx: BrowserContext;
  page: Page;
  refs: Map<string, string>; // ref -> selector
  started: number;
  steps: number;
  blocked: string[];
  sent: WeakMap<Request, number>;
}

let session: Session | null = null;

function lineHash(prev: string, line: string): string {
  return createHash('sha256').update(prev + line).digest('hex');
}

function record(s: Session, r: Request): void {
  let url = r.url();
  if (!/^https?:/.test(url)) return;
  const parts: Array<['url' | 'body' | 'header', string]> = [['url', url]];
  const body = r.postData();
  if (body) parts.push(['body', body]);
  parts.push(['header', JSON.stringify(r.headers())]);
  if (s.sealed) return;
  for (const [where, blob] of parts) {
    const n = findNeedle(blob, s.needles);
    if (!n) continue;
    const host = new URL(url).hostname.toLowerCase();
    if (url.length > 600) url = url.slice(0, 600) + '…';
    const rec = { seq: s.seq++, t: Date.now() - s.started, phase: s.phase, method: r.method(), url, host, encoding: n.encoding, where };
    const line = JSON.stringify(rec);
    s.prev = lineHash(s.prev, line);
    appendFileSync(join(s.dir, 'capture.jsonl'), JSON.stringify({ ...rec, chain: s.prev }) + '\n');
    s.sent.set(r, rec.seq);
    return;
  }
}

async function open(body: any): Promise<object> {
  if (session) await close();
  const id = String(body.run ?? Date.now());
  const dir = join(OUT, id);
  mkdirSync(join(dir, 'screens'), { recursive: true });
  writeFileSync(join(dir, 'capture.jsonl'), '');
  const args = ['--no-first-run', '--disable-dev-shm-usage'];
  if (HOST_RULES) args.push(`--host-resolver-rules=${HOST_RULES}`);
  if (process.env.ROOM_EXTRA_ARGS) args.push(...process.env.ROOM_EXTRA_ARGS.split(' ').filter(Boolean));
  const browser = await chromium.launch({ headless: true, args, executablePath: process.env.ROOM_CHROMIUM || undefined });
  const headers: Record<string, string> = {};
  if (body.gpc) headers['Sec-GPC'] = '1';
  const ctx = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36',
    locale: 'en-IE',
    timezoneId: VISITOR_TZ,
    viewport: { width: 1280, height: 860 },
    extraHTTPHeaders: headers,
    ignoreHTTPSErrors: Boolean(HOST_RULES),
  });
  if (body.gpc) await ctx.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { get: () => true }));
  const blocked: string[] = Array.isArray(body.block) ? body.block : [];
  // A local room has no Sprite network policy, so the lock is applied here and labelled as such.
  if (blocked.length) {
    await ctx.route('**/*', (route) => {
      const h = new URL(route.request().url()).hostname.toLowerCase();
      if (blocked.map((b) => b.replace(/^\*\./, '')).some((b) => h === b || h.endsWith('.' + b))) return route.abort('blockedbyclient');
      return route.continue();
    });
  }
  const page = await ctx.newPage();
  const email: string = body.email;
  session = { id, dir, email, needles: needlesFor(email), phase: 'load', seq: 0, prev: '', browser, ctx, page, refs: new Map(), started: Date.now(), steps: 0, blocked, sent: new WeakMap() };
  const s = session;
  ctx.on('request', (r) => record(s, r));
  // A request that never left the machine (blocked lookup, refused connection) is noted, so a
  // locked tracker is not counted as a delivery. The original line stays: the log only grows.
  ctx.on('requestfailed', (r) => {
    const id = s.sent.get(r);
    if (id === undefined || s.sealed) return;
    const err = r.failure()?.errorText ?? '';
    const rec = { seq: s.seq++, t: Date.now() - s.started, failedSeq: id, error: err };
    const line = JSON.stringify(rec);
    s.prev = lineHash(s.prev, line);
    appendFileSync(join(s.dir, 'capture.jsonl'), JSON.stringify({ ...rec, chain: s.prev }) + '\n');
  });
  let status = 0;
  let error = '';
  try {
    const resp = await page.goto(body.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    status = resp?.status() ?? 0;
    await page.waitForTimeout(Number(body.settleMs ?? 5000));
  } catch (e) {
    error = String(e).split('\n')[0].slice(0, 200);
  }
  return { ok: !error, status, error, run: id, title: await page.title().catch(() => '') };
}

// What the agent sees: visible, interactive things with short refs.
async function look(): Promise<object> {
  const s = need();
  const items = await s.page.evaluate(() => {
    const out: Array<{ sel: string; role: string; text: string; type?: string; frame?: boolean }> = [];
    const vis = (el: Element) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const st = getComputedStyle(el as HTMLElement);
      return r.width > 2 && r.height > 2 && st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
    };
    const label = (el: Element) => {
      const h = el as HTMLInputElement;
      return (h.getAttribute('aria-label') || h.placeholder || h.innerText || h.value || h.name || h.title || h.id || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    };
    // Long menus must not push the sign-up box or the cookie buttons out of view, so form
    // fields come first, then anything inside a banner or dialog, then buttons, then links.
    const inDialog = (el: Element) => Boolean(el.closest('[role=dialog], [aria-modal=true], [id*=cookie i], [class*=cookie i], [id*=consent i], [class*=consent i], [id*=onetrust i], [class*=modal i], [class*=popup i]'));
    const rank = (el: Element) => {
      const tag = el.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return 0;
      if (inDialog(el)) return 1;
      if (tag === 'form' || el.closest('form')) return 2;
      if (tag === 'button' || el.getAttribute('role') === 'button') return 3;
      return 4;
    };
    const els = Array.from(document.querySelectorAll('button, a[href], input, [role=button], [role=link], [role=checkbox], select, textarea, [aria-label*=close i]')).filter((el) => {
      if (!vis(el)) return false;
      const tag = el.tagName.toLowerCase();
      if (tag === 'input' && (el as HTMLInputElement).type === 'hidden') return false;
      if (tag === 'a' && !(el as HTMLElement).innerText.trim()) return false;
      return true;
    });
    els.sort((a, b) => rank(a) - rank(b));
    let i = 0;
    for (const el of els.slice(0, 150)) {
      const tag = el.tagName.toLowerCase();
      const type = (el as HTMLInputElement).type;
      const ref = 'e' + i++;
      el.setAttribute('data-twins-ref', ref);
      out.push({ sel: `[data-twins-ref="${ref}"]`, role: el.getAttribute('role') || tag, text: label(el), type: tag === 'input' ? type : undefined, dialog: inDialog(el) } as any);
    }
    return out;
  }).catch((e) => {
    console.error('look failed:', String(e).split('\n')[0]);
    return [];
  });
  s.refs.clear();
  const list = items.map((it, k) => {
    const ref = 'e' + k;
    s.refs.set(ref, it.sel);
    return `${ref} ${it.role}${it.type ? `[${it.type}]` : ''}${(it as any).dialog ? ' (in banner/dialog)' : ''} "${it.text}"`;
  });
  // Text that often holds a cookie banner or pop-up, so the agent can read it.
  const banner = await s.page.evaluate(() => {
    const cands = Array.from(document.querySelectorAll('[id*=cookie i], [class*=cookie i], [id*=consent i], [class*=consent i], [role=dialog], [aria-modal=true], [id*=onetrust i]'));
    const texts = cands.map((c) => (c as HTMLElement).innerText?.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length > 20);
    return texts.sort((a, b) => b.length - a.length)[0]?.slice(0, 500) ?? '';
  }).catch(() => '');
  const shot = await screen('look');
  return { url: s.page.url(), title: await s.page.title().catch(() => ''), phase: s.phase, dialogText: banner, elements: list, screenshot: shot };
}

async function screen(tag: string): Promise<string> {
  const s = need();
  s.steps++;
  const name = `${String(s.steps).padStart(3, '0')}-${tag}.jpg`;
  await s.page.screenshot({ path: join(s.dir, 'screens', name), type: 'jpeg', quality: 55, timeout: 8000 }).catch(() => {});
  return name;
}

function locate(ref: string) {
  const s = need();
  const sel = s.refs.get(ref);
  if (!sel) throw new Error(`unknown ref ${ref}; call look first`);
  return s.page.locator(sel).first();
}

async function click(body: any): Promise<object> {
  const s = need();
  const el = locate(body.ref);
  const text = (await el.innerText().catch(() => '')) || (await el.getAttribute('aria-label').catch(() => '')) || '';
  // Any click after typing counts as submit. This can only shrink "before submit" claims, never grow them.
  if (s.phase === 'typing') s.phase = 'submit';
  await el.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  await el.click({ timeout: 5000 }).catch(async () => el.click({ timeout: 3000, force: true }));
  await s.page.waitForTimeout(Number(body.waitMs ?? 2000));
  return { ok: true, clicked: text.trim().slice(0, 80), screenshot: await screen('click') };
}

// Typing an email switches the recorder into the "typing" phase: anything sent now
// left before the visitor pressed submit.
async function type(body: any): Promise<object> {
  const s = need();
  const el = locate(body.ref);
  const text: string = body.text === '{email}' ? s.email : body.text;
  if (text.includes('@') && text.trim().toLowerCase() !== s.email.toLowerCase()) throw new Error('the room only types the twin email');
  if (text === s.email) s.phase = 'typing';
  await el.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  await el.click({ timeout: 4000, force: true }).catch(() => {});
  await el.pressSequentially(text, { delay: 55 });
  await s.page.waitForTimeout(1500);
  return { ok: true, screenshot: await screen('type') };
}

async function key(body: any): Promise<object> {
  const s = need();
  const k: string = body.key;
  if (k === 'Enter' && s.phase === 'typing') s.phase = 'submit';
  await s.page.keyboard.press(k);
  await s.page.waitForTimeout(Number(body.waitMs ?? (k === 'Enter' ? 6000 : 1500)));
  return { ok: true, phase: s.phase, screenshot: await screen('key') };
}

async function submitMark(): Promise<object> {
  const s = need();
  s.phase = 'submit';
  return { ok: true, phase: s.phase };
}

async function scroll(body: any): Promise<object> {
  const s = need();
  const to = body.to === 'top' ? 0 : body.to === 'bottom' ? 1e9 : null;
  await s.page.evaluate((y) => (y === null ? window.scrollBy(0, window.innerHeight * 0.8) : window.scrollTo(0, y)), to);
  await s.page.waitForTimeout(1500);
  return { ok: true, screenshot: await screen('scroll') };
}

async function wait(body: any): Promise<object> {
  const s = need();
  await s.page.waitForTimeout(Math.min(Number(body.ms ?? 3000), 15000));
  return { ok: true };
}

async function capture(): Promise<object> {
  const s = need();
  await s.page.waitForTimeout(1500);
  const cookies = await s.ctx.cookies().catch(() => []);
  writeFileSync(join(s.dir, 'cookies.json'), JSON.stringify(cookies.map((c) => ({ name: c.name, domain: c.domain })), null, 1));
  // Seal the log first, so the head reported here is the last line it will ever have.
  s.sealed = true;
  const lines = readFileSync(join(s.dir, 'capture.jsonl'), 'utf8').trim().split('\n').filter(Boolean);
  return { ok: true, run: s.id, dir: s.dir, hits: lines.length, chainHead: s.prev, blocked: s.blocked };
}

async function close(): Promise<object> {
  if (!session) return { ok: true };
  const s = session;
  session = null;
  await s.browser.close().catch(() => {});
  return { ok: true, run: s.id };
}

function need(): Session {
  if (!session) throw new Error('no open page; call open first');
  return session;
}

async function readBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const t = Buffer.concat(chunks).toString('utf8');
  return t ? JSON.parse(t) : {};
}

const routes: Record<string, (b: any) => Promise<object>> = {
  '/open': open,
  '/look': look,
  '/click': click,
  '/type': type,
  '/key': key,
  '/submitted': submitMark,
  '/scroll': scroll,
  '/wait': wait,
  '/capture': capture,
  '/close': close,
};

let queue = Promise.resolve();
const server = createServer((req, res) => {
  const fn = routes[req.url ?? ''];
  if (req.url === '/health') {
    res.end(JSON.stringify({ ok: true, open: Boolean(session) }));
    return;
  }
  if (!fn) {
    res.statusCode = 404;
    res.end('{}');
    return;
  }
  // One action at a time: the page is a single shared thing.
  queue = queue.then(async () => {
    try {
      const out = await fn(await readBody(req));
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(out));
    } catch (e) {
      res.statusCode = 400;
      res.end(JSON.stringify({ ok: false, error: String((e as Error).message ?? e).split('\n')[0].slice(0, 300) }));
    }
  });
});

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });
server.listen(PORT, '127.0.0.1', () => console.log(`room listening on 127.0.0.1:${PORT}`));
