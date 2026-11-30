// The agent. A model reads the goal, picks one tool at a time, sees the result, and keeps
// going until the goal is met. Every step is written down with the agent's reason.
// The tools record and act; they never decide what a capture means (that is classify.ts).
import { randomBytes } from 'node:crypto';
import { writeFileSync, mkdirSync, appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Model, ChatMessage, ToolSpec } from '../connectors/ollama.ts';
import type { Room } from '../room/client.ts';
import { unmask } from '../unmask.ts';
import { selfCheck, type Consent, type RunClass } from '../classify.ts';
import { classifyRunDir, visitCounts, writeManifest, saveCase, caseDir, sha, type CaseFile, type RunMeta } from '../evidence.ts';
import { normaliseEmail } from '../needles.ts';
import { ROLES_VERSION, VENDORS, vendorFor } from '../roles.ts';
import { mail } from '../connectors/agentmail.ts';
import { pine, chunk } from '../connectors/pinecone.ts';
import { crawlPolicies, facts } from '../connectors/apify.ts';
import { fillLetter, lawFor } from '../letters.ts';

export interface Step {
  n: number;
  t: string;
  tool: string;
  reason: string;
  args: Record<string, unknown>;
  result: string; // one plain sentence
  screenshot?: string; // path relative to the case dir
  ms: number;
}

export interface AgentOptions {
  model: Model;
  room: Room;
  shopUrl: string;
  goal: string;
  visitor?: string;
  localTwin?: boolean; // dev only: a twin address without an inbox, clearly labelled
  sendLetters?: boolean;
  gpc?: boolean; // the sister's browser sends the Global Privacy Control signal (Sec-GPC: 1) on every visit
  maxSteps?: number;
  onStep?: (s: Step) => void;
  onSay?: (text: string) => void;
}

const NAMES = ['Maya', 'Noor', 'Ines', 'Theo', 'Ravi', 'Lena', 'Omar', 'Zoe', 'Kai', 'Mira', 'Jonas', 'Ada', 'Leo', 'Sana', 'Eli', 'Nia'];

function tool(name: string, description: string, props: Record<string, object> = {}, required: string[] = []): ToolSpec {
  return {
    type: 'function',
    function: {
      name,
      description,
      parameters: {
        type: 'object',
        properties: { reason: { type: 'string', description: 'one short plain sentence: why this step now' }, ...props },
        required: ['reason', ...required],
      },
    },
  };
}

export const TOOLS: ToolSpec[] = [
  tool('twin_create', 'Create a twin for this shop: a first name and its own email inbox. Call once, first.'),
  tool('room_restore', 'Restore the sealed room to its clean checkpoint. Call before every visit so each run starts clean.'),
  tool('room_open', "Open the shop's homepage in the room. The recorder starts before the page loads.", { url: { type: 'string' } }, ['url']),
  tool('room_look', 'See the current page: interactive elements with refs (e0, e1 ...), any dialog/banner text, and a screenshot.'),
  tool('room_click', 'Click an element by ref from the latest look.', { ref: { type: 'string' } }, ['ref']),
  tool('room_type_email', "Type the twin's email into an input by ref. The room only ever types the twin's own address.", { ref: { type: 'string' } }, ['ref']),
  tool('room_key', 'Press a key: Tab, Enter or Escape.', { key: { type: 'string', enum: ['Tab', 'Enter', 'Escape'] } }, ['key']),
  tool('room_scroll', 'Scroll the page.', { to: { type: 'string', enum: ['down', 'bottom', 'top'] } }, ['to']),
  tool('room_wait', 'Wait for the page (max 15000 ms).', { ms: { type: 'number' } }, ['ms']),
  tool(
    'run_finish',
    'End this visit: stop the recorder, save the evidence, and get the named recipients. Say what you did with cookies.',
    {
      consent: { type: 'string', enum: ['refused', 'none', 'accepted'], description: 'refused = you clicked a reject/decline/necessary-only button; none = no banner was shown; accepted = you accepted' },
      clicked: { type: 'string', description: 'exact text of the consent button you clicked, or empty' },
      banner_text: { type: 'string', description: 'the banner text you saw, or empty' },
      reached_box: { type: 'boolean', description: 'true if you typed the email into a sign-up box' },
      submitted: { type: 'boolean' },
    },
    ['consent', 'clicked', 'reached_box', 'submitted'],
  ),
  tool('verdict', 'Apply the fixed self-check to the finished runs (a leak needs the same company on two fresh runs). Returns UNSAFE, SAFE, MAYBE or NOT_RUN.'),
  tool('lock', "Set the room's network policy to deny these hosts (use hosts from the confirmed recipients). Following visits run with the lock on.", { hosts: { type: 'array', items: { type: 'string' } } }, ['hosts']),
  tool('research', "Crawl the shop's privacy, cookie and contact pages (Apify) and store them for search (Pinecone)."),
  tool('policy_lookup', "Search the shop's own privacy policy for what it says about one recipient.", { company: { type: 'string' } }, ['company']),
  tool('letter_send', 'Write and send the erasure demand from the twin to the shop privacy address, quoting the evidence and the policy line. Only after an UNSAFE verdict.', { to: { type: 'string' } }, ['to']),
  tool('tell_owner', 'Send the person who asked a short plain message with the answer.', { text: { type: 'string' } }, ['text']),
  tool('schedule', 'Set your own reminder to come back to this shop.', { days: { type: 'number' }, why: { type: 'string' } }, ['days', 'why']),
  tool('done', 'Finish the goal with a one-paragraph summary.', { summary: { type: 'string' } }, ['summary']),
];

export function systemPrompt(shopUrl: string, goal: string, visitor: string): string {
  return `You are TWINS, a personal agent. Goal from the person: "${goal}". Shop: ${shopUrl}. Visitor location: ${visitor}.
You protect people's email address. You send a twin (a stand-in person with its own inbox) to the shop inside a sealed room, refuse cookies the way a careful person would, sign up to the newsletter with the twin's email, and see which companies receive it.

How to work:
- Call exactly one tool per turn and give a short reason. Read each result before choosing the next step.
- Start with twin_create. Every visit starts with room_restore, then room_open.
- On the page: room_look. If a cookie or consent banner is shown, refuse: pick the button that rejects/declines/allows only necessary cookies. If there is only "settings/preferences", open it and choose reject or save with everything off. Never accept. If no banner appears after looking twice (scroll once), consent is "none".
- Close newsletter pop-ups that block the page only if they are not the sign-up box. Find an email sign-up box (newsletter pop-up, footer, or sign-up form). room_type_email into it (it leaves the field with Tab by itself), then room_key Enter or click the submit button. Do every visit the same way: type once, then submit. Wait for the confirmation.
- Then run_finish with an honest account of what you clicked. If you cannot reach a box (bot check, captcha, no box), run_finish with reached_box=false. Never try to get around a bot check.
- Do a second fresh visit the same way (restore, open, refuse, sign up, run_finish). A leak only counts if it repeats.
- Then call verdict.
- If UNSAFE: lock the hosts of the confirmed recipients (exact hosts shown in run_finish results), then one more fresh visit to prove the lock works, then research, policy_lookup for the main recipients, letter_send to the privacy address research found (if none, the general contact address it found), tell_owner with the result and the twin's address, schedule a re-test, and done.
- If SAFE: tell_owner it is safe for this visitor, schedule a re-test later, done. If MAYBE: one more fresh visit, then decide with what you have (at most 3 fresh visits in all); a MAYBE is told to the owner as a maybe. If NOT_RUN: tell_owner plainly why it could not be tested, done.
- Write to the person in plain, short words. Name the shop, what you clicked, and who got the email.`;
}

const RECENT = 6;
const KEEP_FULL = new Set(['run_finish', 'verdict', 'research', 'policy_lookup', 'twin_create', 'lock']);

// Letters go out only when sending is on, and, if the owner listed shops (TWINS_SEND_LETTERS_TO=a.com,b.com),
// only to those shops; every other letter is written and shown but not sent.
// Text that reads like a cookie or consent banner, so a terms-of-service or newsletter popup is never quoted as one.
export function isCookieText(t: unknown): boolean {
  return typeof t === 'string' && /cookie|consent|tracking technolog|privacy (choices|preferences|settings)|do not sell|opt[ -]out/i.test(t);
}

export function maySendLetter(shop: string, sendLetters: boolean, list = process.env.TWINS_SEND_LETTERS_TO ?? ''): boolean {
  const only = list.split(',').map((x) => x.trim().replace(/^www\./, '')).filter(Boolean);
  return sendLetters && (only.length === 0 || only.includes(shop));
}

export class Agent {
  o: AgentOptions;
  caseId: string;
  shop: string;
  dir: string;
  twin: { name: string; email: string; inbox?: string; local?: boolean } | null = null;
  runs: string[] = [];
  pageLoaded = true;
  leftField = false;
  lockRuns: string[] = [];
  locked: string[] = [];
  lockRules: Array<Record<string, string>> = [];
  currentRun: string | null = null;
  lastRestore: { ms: number; how: string; checkpoint?: string } | null = null;
  runClasses = new Map<string, RunClass | null>();
  jev: CaseFile['jev'] = [];
  steps: Step[] = [];
  verdictV: ReturnType<typeof selfCheck> | null = null;
  research: { privacyEmails: string[]; otherEmails: string[]; policyUrl: string; pages: number } | null = null;
  pageTexts: Array<{ url: string; text: string }> = [];
  policyLines: Record<string, string> = {};
  letters: Array<{ to: string; subject: string; sent: boolean; id?: string }> = [];
  said: string[] = [];
  reminders: Array<{ days: number; why: string }> = [];
  summary = '';
  lastLookBanner = '';

  constructor(o: AgentOptions) {
    this.o = o;
    this.shop = new URL(o.shopUrl).hostname.replace(/^www\./, '');
    this.caseId = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + '-' + randomBytes(2).toString('hex');
    this.dir = caseDir(this.shop, this.caseId);
    mkdirSync(this.dir, { recursive: true });
  }

  private log(s: Step) {
    this.steps.push(s);
    appendFileSync(join(this.dir, 'steps.jsonl'), JSON.stringify(s) + '\n');
    this.o.onStep?.(s);
  }

  async run(): Promise<CaseFile> {
    const visitor = this.o.visitor ?? 'IE (EU)';
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt(this.o.shopUrl, this.o.goal, visitor) },
      { role: 'user', content: this.o.goal },
    ];
    const max = this.o.maxSteps ?? Number(process.env.TWINS_MAX_STEPS ?? 60);
    let finished = false;
    try {
    for (let n = 1; n <= max && !finished; n++) {
      const reply = await this.chat(messages);
      messages.push({ role: 'assistant', content: reply.content ?? '', tool_calls: reply.tool_calls });
      const calls = reply.tool_calls ?? [];
      if (!calls.length) {
        messages.push({ role: 'user', content: 'Call one tool. When the goal is met, call done.' });
        continue;
      }
      for (const c of calls.slice(0, 1)) {
        const name = c.function.name;
        const args = (typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments) : c.function.arguments) as Record<string, any>;
        const t0 = performance.now();
        let result: { text: string; data?: unknown; screenshot?: string };
        try {
          result = await this.exec(name, args);
        } catch (e) {
          result = { text: `failed: ${String((e as Error).message ?? e).slice(0, 300)}` };
        }
        const { reason, ...rest } = args;
        this.log({ n, t: new Date().toISOString(), tool: name, reason: String(reason ?? ''), args: rest, result: result.text, screenshot: result.screenshot, ms: Math.round(performance.now() - t0) });
        messages.push({ role: 'tool', tool_name: name, content: JSON.stringify({ result: result.text, ...(result.data ? { data: result.data } : {}) }).slice(0, KEEP_FULL.has(name) ? 6000 : 4000) });
        if (name === 'done') finished = true;
      }
      // Keep context small: old page looks are dropped once newer ones exist.
      this.trim(messages);
    }
    } catch (e) {
      // A run that dies after both fresh visits still has a verdict: keep it. With fewer visits nothing is
      // saved, so a broken run can never replace a finished case on the board.
      const why = String((e as Error).message ?? e).slice(0, 300);
      this.log({ n: this.steps.length + 1, t: new Date().toISOString(), tool: 'run_error', reason: 'the run stopped', args: {}, result: why, ms: 0 });
      if (this.runs.length >= 2) this.save();
      throw e;
    }
    return this.save();
  }

  // The connector link sometimes drops for a moment; a model call is tried again, never when credit is out.
  private async chat(messages: ChatMessage[]) {
    for (let i = 1; ; i++) {
      try {
        return await this.o.model.chat(messages, TOOLS);
      } catch (e) {
        const msg = String((e as Error).message ?? e);
        if (i >= 4 || /\b402\b|credit/i.test(msg)) throw e;
        await new Promise((r) => setTimeout(r, [5000, 15000, 30000][i - 1]));
      }
    }
  }

  // Every call resends the conversation, so old results are shortened. The last few stay whole;
  // results later steps still need (hosts, addresses, verdicts) keep their first part.
  private trim(messages: ChatMessage[]) {
    const tools = messages.map((m, i) => (m.role === 'tool' ? i : -1)).filter((i) => i >= 0);
    const looks = tools.filter((i) => messages[i].tool_name === 'room_look');
    for (const i of looks.slice(0, -2)) messages[i] = { ...messages[i], content: '{"result":"(older page view removed)"}' };
    for (const i of tools.slice(0, -RECENT)) {
      const m = messages[i];
      const cap = KEEP_FULL.has(m.tool_name ?? '') ? 1500 : 300;
      if (m.content.length > cap) messages[i] = { ...m, content: m.content.slice(0, cap) + '…(shortened)' };
    }
  }

  // Only visits made with the final lock decide whether the lock works.
  finalLockRuns(): string[] {
    const key = JSON.stringify(this.lockRules);
    return this.lockRuns.filter((r) => this.runLock.get(r) === key);
  }
  runLock = new Map<string, string>();

  save(): CaseFile {
    const c: CaseFile = {
      case: this.caseId,
      shop: this.shop,
      twin: { name: this.twin?.name ?? '', email: this.twin?.email ?? '' },
      goal: this.o.goal,
      runs: this.runs,
      lockRuns: this.lockRuns,
      verdict: selfCheck(this.runs.map((r) => this.runClasses.get(r) ?? null)),
      lock: this.locked.length
        ? {
            hosts: this.locked,
            result: this.finalLockRuns().length ? (this.finalLockRuns().every((r) => { const x = this.runClasses.get(r); return x !== null && x !== undefined && !x.leak; }) ? 'CLEAN' : 'STILL_LEAKS') : 'NOT_RUN',
            signupStillWorks: this.finalLockRuns().some((r) => this.runClasses.get(r) !== null),
          }
        : undefined,
      jev: this.jev,
      rolesVersion: ROLES_VERSION,
      finishedAt: new Date().toISOString(),
    };
    saveCase(c);
    writeFileSync(join(this.dir, 'outcome.json'), JSON.stringify({ research: this.research, policyLines: this.policyLines, letters: this.letters, said: this.said, reminders: this.reminders, summary: this.summary, model: this.o.model.name, room: { kind: this.o.room.kind, name: this.o.room.name } }, null, 1));
    return c;
  }

  private shot(run: string | null, name?: string): string | undefined {
    if (!run || !name) return undefined;
    return `${run}/screens/${name}`;
  }

  async exec(name: string, a: Record<string, any>): Promise<{ text: string; data?: unknown; screenshot?: string }> {
    const room = this.o.room;
    if (name !== 'room_key' && name !== 'room_type_email') this.leftField = false;
    switch (name) {
      case 'twin_create': {
        if (this.twin) return { text: `twin already exists: ${this.twin.name} <${this.twin.email}>` };
        const first = NAMES[randomBytes(1)[0] % NAMES.length];
        const user = `${first.toLowerCase()}.${randomBytes(3).toString('hex')}`;
        if (this.o.localTwin) {
          this.twin = { name: first, email: `${user}@twins-local.invalid`, local: true };
          return { text: `created twin ${first} with address ${this.twin.email} (local test address, no inbox)` };
        }
        // One real inbox holds every twin; each shop gets its own address on it, so any mail
        // (and any leak) is tied to exactly one shop.
        const base = process.env.TWINS_TWIN_INBOX;
        if (base) {
          const tag = `${this.shop.replace(/[^a-z0-9]/g, '').slice(0, 20)}-${randomBytes(2).toString('hex')}`;
          const email = base.replace('@', `+${tag}@`);
          const name = base.split(/[.@+]/)[0].replace(/^./, (c) => c.toUpperCase());
          this.twin = { name, email, inbox: base };
          return { text: `created twin ${name} with address ${email} (delivered to the twin inbox)` };
        }
        const inbox = await mail.createInbox(user, `${first} ${String.fromCharCode(65 + (randomBytes(1)[0] % 26))}`);
        this.twin = { name: first, email: inbox.email, inbox: inbox.inbox_id };
        return { text: `created twin ${first} with inbox ${inbox.email}` };
      }
      case 'room_restore': {
        if (this.currentRun) return { text: 'finish the current visit with run_finish first' };
        const r = await room.restore();
        this.lastRestore = r;
        return { text: r.how };
      }
      case 'room_open': {
        if (!this.twin) return { text: 'create the twin first' };
        if (!this.lastRestore) return { text: 'restore the room first so the visit starts clean' };
        // Visits are capped so a run cannot loop: 3 fresh visits decide (4 if one did not count), 2 locked ones prove the lock.
        const counted = this.runs.filter((r) => this.runClasses.get(r)).length;
        if (!this.locked.length && (counted >= 3 || this.runs.length >= 4)) return { text: `no more fresh visits: ${this.runs.length} are done. Call verdict and act on it now: if UNSAFE lock and prove it; if SAFE or MAYBE tell the owner exactly that, schedule a re-test, and call done.` };
        if (this.locked.length && this.lockRuns.length >= 2) return { text: 'the lock has been tested twice already. Carry on: research, policy_lookup, letter_send, tell_owner, schedule, done.' };
        const run = `run-${this.runs.length + this.lockRuns.length + 1}`;
        this.currentRun = run;
        this.lastLookBanner = '';
        const r = await room.act('/open', { url: a.url ?? this.o.shopUrl, email: this.twin.email, run: `${this.caseId}-${run}`, gpc: Boolean(this.o.gpc) });
        this.pageLoaded = Boolean(r.ok);
        if (!r.ok) return { text: `page did not load: ${r.error}. This visit will not count toward the verdict; finish it, then restore and open again for a fresh visit.` };
        return { text: `opened ${a.url ?? this.o.shopUrl} (HTTP ${r.status}, "${r.title}"); recorder running${this.o.gpc ? '; Global Privacy Control signal on' : ''}${this.locked.length ? `; lock on: ${this.locked.length} hosts denied` : ''}` };
      }
      case 'room_look': {
        const r = await room.act('/look');
        if (r.ok === false) return { text: `failed: ${r.error}` };
        // Only a dialog about cookies or consent counts as the cookie banner (not a terms or sign-up popup).
        if (isCookieText(r.dialogText)) this.lastLookBanner = r.dialogText;
        return {
          text: `page ${r.url}: ${r.elements.length} elements${r.dialogText ? '; a dialog/banner is showing' : ''}`,
          data: { url: r.url, title: r.title, dialog: r.dialogText, elements: r.elements },
          screenshot: this.shot(this.currentRun, r.screenshot),
        };
      }
      case 'room_click': {
        const r = await room.act('/click', { ref: a.ref });
        if (r.ok === false) return { text: `failed: ${r.error}` };
        return { text: `clicked "${r.clicked}"`, screenshot: this.shot(this.currentRun, r.screenshot) };
      }
      case 'room_type_email': {
        const r = await room.act('/type', { ref: a.ref, text: '{email}' });
        if (r.ok === false) return { text: `failed: ${r.error}` };
        // Every visit leaves the field the same way a person moving on would (Tab), because some trackers fire
        // when the field loses focus. Visits that differ here would not be comparable.
        const k = await room.act('/key', { key: 'Tab' });
        this.leftField = k.ok !== false;
        return { text: `typed the twin's email into ${a.ref} and left the field (Tab)${k.ok === false ? ' (Tab failed)' : ''}`, screenshot: this.shot(this.currentRun, (k.ok !== false && k.screenshot) || r.screenshot) };
      }
      case 'room_key': {
        // Typing already left the field with Tab; a second Tab straight after would move past the submit button.
        if (a.key === 'Tab' && this.leftField) { this.leftField = false; return { text: 'pressed Tab (the field was already left after typing)' }; }
        this.leftField = false;
        const r = await room.act('/key', { key: a.key });
        if (r.ok === false) return { text: `failed: ${r.error}` };
        return { text: `pressed ${a.key}`, screenshot: this.shot(this.currentRun, r.screenshot) };
      }
      case 'room_scroll': {
        const r = await room.act('/scroll', { to: a.to === 'down' ? undefined : a.to });
        return { text: `scrolled ${a.to}`, screenshot: this.shot(this.currentRun, r.screenshot) };
      }
      case 'room_wait': {
        await room.act('/wait', { ms: a.ms });
        return { text: `waited ${Math.min(Number(a.ms) || 0, 15000)} ms` };
      }
      case 'run_finish':
        return this.finishRun(a);
      case 'verdict': {
        const v = selfCheck(this.runs.map((r) => this.runClasses.get(r) ?? null));
        this.verdictV = v;
        const hosts = new Set<string>();
        for (const r of this.runs) for (const x of this.runClasses.get(r)?.recipients ?? []) if (v.confirmed.includes(x.company)) x.hosts.forEach((h) => hosts.add(h));
        return { text: `${v.verdict}: ${v.reason}${v.confirmed.length ? `; confirmed: ${v.confirmed.join(', ')}` : ''}`, data: { ...v, hostsToLock: [...hosts] } };
      }
      case 'lock': {
        const seen = new Set<string>();
        for (const r of [...this.runs, ...this.lockRuns]) for (const x of this.runClasses.get(r)?.recipients ?? []) x.hosts.forEach((h) => seen.add(h));
        const asked = (a.hosts as string[]).map((h) => String(h).toLowerCase()).filter((h) => seen.has(h));
        if (!asked.length) return { text: 'none of those hosts were seen in this case; lock only hosts from the evidence' };
        // Trackers hop to another address once one is blocked, so each company's whole family of
        // domains from the published table is refused too (never the shop's own domain or host).
        const family = new Set<string>();
        const companyOf = new Map<string, string>();
        for (const r of [...this.runs, ...this.lockRuns]) for (const x of this.runClasses.get(r)?.recipients ?? []) x.hosts.forEach((h) => companyOf.set(h, x.company));
        for (const h of asked) {
          const v = vendorFor(h) ?? VENDORS.find((x) => x.company === companyOf.get(h)) ?? null;
          if (v && v.role !== 'first-party') v.suffixes.forEach((x) => { family.add(x); family.add(`*.${x}`); });
        }
        const hosts = [...new Set([...this.locked, ...asked, ...family])];
        const r = await room.lock(hosts);
        this.locked = hosts;
        this.lockRules = r.rules;
        return { text: r.how, data: { rules: r.rules } };
      }
      case 'research': {
        const pages = await crawlPolicies(this.o.shopUrl);
        const f = facts(pages);
        const recs = pages.flatMap((p, i) => chunk(p.text).map((t, k) => ({ _id: `${this.shop}-${i}-${k}`, chunk_text: t, url: p.url, shop: this.shop })));
        for (let i = 0; i < recs.length; i += 90) await pine.upsert(`policy-${this.shop}`, recs.slice(i, i + 90));
        this.research = { ...f, pages: pages.length };
        this.pageTexts = pages.map((p) => ({ url: p.url, text: p.text }));
        return { text: `read ${pages.length} privacy/cookie/contact pages; privacy contacts: ${f.privacyEmails.join(', ') || 'none found'}; other contacts: ${f.otherEmails.join(', ') || 'none'}; policy: ${f.policyUrl || 'not found'}`, data: this.research };
      }
      case 'policy_lookup': {
        const company = String(a.company);
        const short = company.replace(/\s*\(.*\)/, '');
        const v = VENDORS.find((x) => x.company === company);
        // Every name the company goes by: "Meta (Facebook)" -> meta, facebook, plus its domains' first words.
        const aliases = [...new Set([short, ...(company.match(/\(([^)]+)\)/)?.[1].split(/,\s*/) ?? []), ...(v?.suffixes.map((x) => x.split('.')[0]) ?? [])].map((x) => x.toLowerCase()).filter((x) => x.length > 2))];
        const hasName = (t: string) => aliases.find((al) => new RegExp(`\\b${al.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(t));
        if (!this.pageTexts.length) return { text: 'call research first so the policy text is loaded' };
        const named = this.pageTexts.filter((p) => hasName(p.text));
        if (!named.length) {
          this.policyLines[company] = `Your privacy policy (${this.research?.policyUrl || this.pageTexts[0].url}) does not name ${short} (checked: ${aliases.join(', ')}; ${this.pageTexts.length} pages).`;
          return { text: this.policyLines[company] };
        }
        // Pinecone ranks the passages by meaning; only passages that actually name the company are quoted.
        const hits = await pine.search(`policy-${this.shop}`, `share email personal information with ${short} for advertising`, 10).catch(() => []);
        const best = hits.find((h) => h.fields.chunk_text && hasName(h.fields.chunk_text));
        const src = best ? { text: best.fields.chunk_text, url: best.fields.url } : { text: named[0].text, url: named[0].url };
        const al = hasName(src.text)!;
        const k = src.text.toLowerCase().indexOf(al);
        const clause = src.text.slice(Math.max(0, k - 160), k + 220).replace(/\s+/g, ' ').trim();
        this.policyLines[company] = `Your privacy policy says: "…${clause}…" (${src.url}).`;
        return { text: this.policyLines[company] };
      }
      case 'letter_send':
        return this.sendLetter(String(a.to));
      case 'tell_owner': {
        this.said.push(String(a.text));
        this.o.onSay?.(String(a.text));
        return { text: 'told the owner' };
      }
      case 'schedule': {
        this.reminders.push({ days: Number(a.days), why: String(a.why) });
        return { text: `will come back in ${a.days} days: ${a.why}` };
      }
      case 'done': {
        this.summary = String(a.summary ?? '');
        return { text: 'goal finished' };
      }
      default:
        return { text: `no tool named ${name}` };
    }
  }

  private async finishRun(a: Record<string, any>): Promise<{ text: string; data?: unknown }> {
    if (!this.currentRun || !this.twin) return { text: 'no visit in progress' };
    const run = this.currentRun;
    const cap = await this.o.room.act('/capture');
    await this.o.room.act('/close');
    const rd = join(this.dir, run);
    await this.o.room.fetchRun(`${this.caseId}-${run}`, rd);
    // Unmask every host that got the email.
    const hosts = new Set<string>();
    if (existsSync(join(rd, 'capture.jsonl'))) for (const l of readFileSync(join(rd, 'capture.jsonl'), 'utf8').split('\n').filter(Boolean)) { const h = JSON.parse(l).host; if (h) hosts.add(h); }
    const chains: Record<string, string[]> = {};
    for (const h of hosts) chains[h] = (await unmask(h)).chain;
    writeFileSync(join(rd, 'dns.json'), JSON.stringify(chains, null, 1));
    const consent: Consent = a.consent === 'accepted' ? 'accepted' : this.o.gpc ? 'gpc' : a.consent === 'refused' ? 'refused' : 'none';
    const meta: RunMeta = {
      run,
      shop: this.shop,
      url: this.o.shopUrl,
      visitor: this.o.visitor ?? 'IE (EU)',
      consent,
      consentClicked: String(a.clicked ?? ''),
      bannerText: String(this.lastLookBanner || (isCookieText(a.banner_text) ? a.banner_text : '') || '').slice(0, 600), // the page's own text first
      room: { kind: this.o.room.kind, name: this.o.room.name, restoreMs: this.lastRestore?.ms ?? -1, restoreHow: this.lastRestore?.how ?? '', checkpoint: this.lastRestore?.checkpoint },
      lock: this.lockRules,
      reachedBox: Boolean(a.reached_box),
      submitted: Boolean(a.submitted),
      pageLoaded: this.pageLoaded,
      startedAt: new Date().toISOString(),
      twinEmailSha256: sha(normaliseEmail(this.twin.email)),
      chainHead: cap.chainHead ?? '',
    };
    writeFileSync(join(rd, 'run.json'), JSON.stringify(meta, null, 1));
    writeManifest(rd);
    const { cls } = classifyRunDir(rd);
    this.runClasses.set(run, visitCounts(meta) ? cls : null);
    (this.locked.length ? this.lockRuns : this.runs).push(run);
    this.runLock.set(run, JSON.stringify(this.lockRules));
    this.currentRun = null;
    this.lastRestore = null;
    const leakers = cls.recipients.filter((r) => r.leak);
    const text = !meta.pageLoaded
      ? 'visit saved, but the shop\'s page never finished loading, so it does not count toward the verdict'
      : !meta.reachedBox
      ? 'visit saved: the sign-up box was not reached'
      : leakers.length
        ? `visit saved: ${leakers.length} outside companies got the email: ${leakers.map((r) => `${r.company} (${r.why}${r.viaChain.length ? `, hidden as ${r.hosts[0]}` : ''})`).join('; ')}`
        : 'visit saved: no outside company got the email';
    return {
      text,
      data: { recipients: cls.recipients.map((r) => ({ company: r.company, role: r.role, hosts: r.hosts, encodings: r.encodings, beforeSubmit: r.beforeSubmit, leak: r.leak, why: r.why })) },
    };
  }

  private async sendLetter(to: string): Promise<{ text: string }> {
    if (!this.twin) return { text: 'no twin' };
    const v = this.verdictV ?? selfCheck(this.runs.map((r) => this.runClasses.get(r) ?? null));
    if (v.verdict !== 'UNSAFE') return { text: 'letters go out only after an UNSAFE verdict' };
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(to)) return { text: 'that is not an email address' };
    const first = JSON.parse(readFileSync(join(this.dir, this.runs[0], 'run.json'), 'utf8')) as RunMeta;
    const cls = this.runClasses.get(this.runs[0])!;
    const rec = cls.recipients.filter((r) => v.confirmed.includes(r.company));
    // The letter links to the public proof page on the home Sprite: every capture, hash and screenshot.
    const link = `${process.env.TWINS_PUBLIC_URL ?? ''}/case/${this.shop}/${this.caseId}`;
    const law = lawFor(first.visitor);
    const letter = fillLetter({
      twinEmail: this.twin.email,
      twinName: this.twin.name,
      legalName: this.shop,
      shopUrl: this.o.shopUrl,
      dateUtc: first.startedAt.slice(0, 16).replace('T', ' ') + ' UTC',
      visitorCountry: first.visitor,
      consentAction: first.consent === 'gpc' ? `sent the Global Privacy Control signal${first.consentClicked ? ` and clicked "${first.consentClicked}"` : ''}` : first.consent === 'refused' ? `clicked "${first.consentClicked}"` : 'was shown no cookie banner',
      bannerShort: first.bannerText.slice(0, 120),
      encoding: [...new Set(rec.flatMap((r) => r.encodings))].join(', '),
      recipients: rec.map((r) => `${r.company} (${r.hosts.join(', ')}${r.beforeSubmit ? ', before I pressed submit' : ''})`).join('; '),
      policyLines: rec.map((r) => this.policyLines[r.company]).filter(Boolean),
      proofLink: link,
      law,
    });
    const sent = maySendLetter(this.shop, Boolean(this.o.sendLetters)) && !this.twin.local && this.twin.inbox;
    let id: string | undefined;
    if (sent) id = (await mail.send(this.twin.inbox!, to, letter.subject, letter.text)).message_id;
    this.letters.push({ to, subject: letter.subject, sent: Boolean(sent), id });
    writeFileSync(join(this.dir, `letter-${this.letters.length}.txt`), `To: ${to}\nSubject: ${letter.subject}\n\n${letter.text}`);
    return { text: sent ? `sent the erasure demand to ${to} from ${this.twin.email}` : `wrote the erasure demand to ${to}; it waits for the owner's OK before it is sent` };
  }
}
