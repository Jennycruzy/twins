// Mail in. Two kinds of inbox:
//  - the front door (TWINS_FRONT_INBOX): people write "check allbirds.com"; the agent answers by email.
//  - twin inboxes: mail a shop sends to a twin. Receipts are forwarded by replying in the owner's own
//    thread with the front door (so the owner's real address is never stored anywhere in TWINS),
//    marketing is held, and mail from a company the twin never met is evidence the address travelled.
import { appendFileSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { mail } from '../connectors/agentmail.ts';
import { OllamaModel } from '../connectors/ollama.ts';
import { pine } from '../connectors/pinecone.ts';
import { loadCases, EVIDENCE } from '../evidence.ts';
import { obituary } from '../obituary.ts';

const FRONT = process.env.TWINS_FRONT_INBOX ?? '';
const LOG = join(EVIDENCE, '_mail.jsonl');
const OWNER = join(EVIDENCE, '_owner-thread.json'); // a message id only, never an address

function note(x: object) {
  mkdirSync(EVIDENCE, { recursive: true });
  appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), ...x }) + '\n');
}

const seen = new Set<string>();

export async function handleInbound(payload: any): Promise<void> {
  if (payload.event_type !== 'message.received') return;
  if (seen.has(payload.event_id)) return;
  const m = payload.message ?? {};
  const inbox: string = m.inbox_id;
  const from: string = String(m.from_ ?? m.from ?? '');
  const subject: string = String(m.subject ?? '');
  const text: string = String(m.extracted_text ?? m.text ?? '').slice(0, 6000);
  const to: string[] = Array.isArray(m.to) ? m.to.map(String) : [String(m.to ?? '')];
  if (inbox === FRONT) await frontDoor(m.message_id, from, subject, text);
  else await twinMail(inbox, m.message_id, from, subject, text, to);
  seen.add(payload.event_id);
}

async function frontDoor(id: string, from: string, subject: string, text: string) {
  const { normaliseShop, startGoal } = await import('./server.ts');
  const words = `${subject} ${text}`.match(/[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [];
  const shop = words.map(normaliseShop).find(Boolean);
  note({ kind: 'front', from_domain: from.split('@')[1], subject, shop });
  // The first person to write keeps this thread as their forwarding line. Only the message id is kept.
  // Only the owner's thread becomes the forwarding line. Home keeps a hash of the owner's address, never the address.
  const addr = (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();
  const isOwner = Boolean(process.env.TWINS_OWNER_SHA256) && createHash('sha256').update(addr).digest('hex') === process.env.TWINS_OWNER_SHA256;
  if (isOwner && /\b(start|protect me)\b/i.test(`${subject} ${text}`)) {
    writeFileSync(OWNER, JSON.stringify({ messageId: id, since: new Date().toISOString() }));
    if (!shop) {
      await mail.reply(FRONT, id, 'Done. Receipts Mira\'s sisters receive will come to you in this thread. Send me any shop, like "check allbirds.com".');
      return;
    }
  }
  if (!shop) {
    await mail.reply(FRONT, id, 'Send me a shop\'s website, like "check allbirds.com", and I will send one of Mira\'s sisters there first and tell you who gets your email.');
    return;
  }
  const { budgetLeft } = await import('../connectors/ollama.ts');
  if (!isOwner && budgetLeft().calls < Number(process.env.TWINS_PUBLIC_FLOOR ?? 130)) {
    await mail.reply(FRONT, id, 'The sisters are resting: today\'s model credit is used up. Every finished visit is on the Leak Board, with its proof.');
    return;
  }
  await mail.reply(FRONT, id, `On it. One of Mira's sisters is going to ${new URL(shop).hostname} for you now, so you never have to give them your email. I'll write back in about fifteen minutes, when she has visited twice.`);
  const said: string[] = [];
  const l = startGoal(shop, `Is it safe to sign up to ${new URL(shop).hostname}? Protect me there.`, (t) => said.push(t));
  const public_ = process.env.TWINS_PUBLIC_URL ?? '';
  const wait = async () => {
    while (!l.done) await new Promise((r) => setTimeout(r, 3000));
    const host = new URL(shop).hostname.replace(/^www\./, '');
    const proof = l.caseId ? `${public_}/case/${host}/${l.caseId}` : '';
    // The answer is her obituary (or her good news), written from the evidence; the agent's own words follow.
    const { family } = await import('./family.ts');
    const n = family().sisters.find((m) => m.case === l.caseId)?.n ?? 0;
    const obit = l.caseId ? obituary(join(EVIDENCE, host, l.caseId), n, proof) : '';
    const body = obit ? `${obit}${said.length ? `\n\n---\nFrom the agent:\n${said.join('\n\n')}` : ''}` : `${said.join('\n\n') || 'Her visit could not finish this time.'}\n\nProof: ${proof}`;
    await mail.reply(FRONT, id, body);
  };
  wait().catch((e) => note({ kind: 'front-error', error: String(e) }));
}

// One fixed question to the model, answered with one word from a fixed list.
async function classify(question: string, options: string[]): Promise<string> {
  const out = await new OllamaModel().text(`Answer with exactly one word from this list: ${options.join(', ')}.`, question);
  const w = out.trim().toLowerCase().replace(/[^a-z_]/g, '');
  return options.find((o) => w.startsWith(o)) ?? options[options.length - 1];
}

const addrOf = (x: string) => (x.match(/<([^>]+)>/)?.[1] ?? x).trim().toLowerCase();
const domainOf = (x: string) => addrOf(x).split('@')[1] ?? '';
const sameOrg = (host: string, shop: string) => host === shop || host.endsWith('.' + shop);

// Which case a message belongs to, and how we know. Only an exact per-shop address proves which
// shop the address was given to; everything else is matched by who sent it, and never counts as a leak.
export function attribute(toAddrs: string[], from: string, subject: string, cases = loadCases()): { dir?: string; shop?: string; how: 'address' | 'letter-reply' | 'sender' | 'none' } {
  const tos = toAddrs.map(addrOf);
  const recent = [...cases].reverse();
  const exact = recent.find(({ c }) => c.twin.email && c.twin.email.includes('+') && tos.includes(c.twin.email.toLowerCase()));
  if (exact) return { dir: exact.dir, shop: exact.c.shop, how: 'address' };
  const host = domainOf(from);
  const letters = (dir: string): Array<{ to: string; sent: boolean }> => {
    try { return JSON.parse(readFileSync(join(dir, 'outcome.json'), 'utf8')).letters ?? []; } catch { return []; }
  };
  const reply = recent.find(({ c, dir }) => (c.twin.email && subject.toLowerCase().includes(c.twin.email.toLowerCase())) || letters(dir).some((l) => l.sent && sameOrg(host, domainOf(l.to)) && /\b(re|aw|sv|antw)\b|erasure|request|inquiry|ticket|privacy/i.test(subject)));
  if (reply) return { dir: reply.dir, shop: reply.c.shop, how: 'letter-reply' };
  const bySender = recent.find(({ c }) => sameOrg(host, c.shop.replace(/^www\./, '')));
  if (bySender) return { dir: bySender.dir, shop: bySender.c.shop, how: 'sender' };
  return { how: 'none' };
}

async function twinMail(inbox: string, id: string, from: string, subject: string, text: string, toAddrs: string[]) {
  const at = attribute(toAddrs, from, subject);
  const fromDomain = domainOf(from);
  if (at.how === 'none') {
    note({ kind: 'twin', inbox, shop: null, from_domain: fromDomain, subject, who: 'unknown', how: 'none' });
    return;
  }
  const shop = at.shop!;
  if (at.how === 'letter-reply') {
    // A shop answering the erasure demand: judged and kept with the case, never treated as a leak.
    const answer = await classify(`We sent ${shop} a request to erase an email address and tell the companies it was shared with. Their reply, subject "${subject}": "${text.slice(0, 2500)}". Is this: done (they confirm erasure), asks (they ask for more information or identity proof), refused, or autoreply (a ticket number or automatic acknowledgement only)?`, ['done', 'asks', 'refused', 'autoreply']);
    appendFileSync(join(at.dir!, 'replies.jsonl'), JSON.stringify({ t: new Date().toISOString(), from_domain: fromDomain, subject, answer, text: text.slice(0, 4000) }) + '\n');
    if (existsSync(OWNER)) {
      const { messageId } = JSON.parse(readFileSync(OWNER, 'utf8'));
      await mail.reply(FRONT, messageId, `${shop} answered the erasure demand: ${answer}.\n\nSubject: ${subject}\n\n${text.slice(0, 1500)}`);
    }
    note({ kind: 'letter-reply', inbox, shop, from_domain: fromDomain, subject, answer, judgedBy: 'model' });
    return;
  }
  // Only mail to the exact per-shop address can prove the address travelled.
  const who = at.how === 'address' ? await classify(`This address was only ever given to ${shop}. A message arrived from the domain "${fromDomain}" with subject "${subject}". Text: "${text.slice(0, 1500)}". Is the sender the shop itself (or its own mail service), a stranger (a different company), or a scam?`, ['shop', 'stranger', 'scam']) : 'shop';
  const kind = who === 'shop' ? await classify(`Subject "${subject}". Text: "${text.slice(0, 1500)}". Is this a receipt (order, shipping, account or password message the person needs) or marketing?`, ['receipt', 'marketing']) : 'none';
  await pine.upsert('mail', [{ _id: `${inbox}-${id}`, chunk_text: `${subject}\n${text}`.slice(0, 3000), shop, from: fromDomain }]).catch(() => {});
  let commonBuyer = '';
  if (who === 'stranger') {
    const hits = await pine.search('mail', `${subject}\n${text}`.slice(0, 1000), 5).catch(() => []);
    const others = hits.filter((h) => h.fields.shop && h.fields.shop !== shop && h.score > 0.85);
    if (others.length) commonBuyer = `the same mail also reached the twin for ${others.map((o) => o.fields.shop).join(', ')}`;
  }
  let forwarded = false;
  if (kind === 'receipt' && existsSync(OWNER)) {
    const { messageId } = JSON.parse(readFileSync(OWNER, 'utf8'));
    await mail.reply(FRONT, messageId, `Your sister at ${shop} got this. Forwarding it to you.\n\nFrom: ${fromDomain}\nSubject: ${subject}\n\n${text}`);
    forwarded = true;
  }
  if (who !== 'shop' && existsSync(OWNER)) {
    const { messageId } = JSON.parse(readFileSync(OWNER, 'utf8'));
    await mail.reply(FRONT, messageId, `Your sister's address for ${shop} just got mail from ${fromDomain} ("${subject}"), a company you never gave it to.${commonBuyer ? ' ' + commonBuyer + '.' : ''} That is proof the address travelled.`);
  }
  note({ kind: 'twin', inbox, shop, how: at.how, from_domain: fromDomain, subject, who, mailKind: kind, forwarded, commonBuyer, judgedBy: 'model' });
}

// The connector does not expose webhooks, so the agent checks its inboxes itself.
const SEEN = join(EVIDENCE, '_mail-seen.json');

export async function pollOnce(inboxes: string[]): Promise<number> {
  const seen: Record<string, true> = existsSync(SEEN) ? JSON.parse(readFileSync(SEEN, 'utf8')) : {};
  const first = Object.keys(seen).length === 0;
  let n = 0;
  const save = () => {
    mkdirSync(EVIDENCE, { recursive: true });
    writeFileSync(SEEN, JSON.stringify(seen));
  };
  for (const inbox of inboxes) {
    for (const m of await mail.list(inbox)) {
      const key = `${inbox}/${m.message_id}`;
      if (seen[key]) continue;
      // Mail the agent sent itself (letters, replies) is not new mail.
      // On the very first check, everything already there counts as read.
      if (first || (m.labels ?? []).includes('sent')) {
        seen[key] = true;
        continue;
      }
      try {
        const full = await mail.get(inbox, m.message_id);
        await handleInbound({ event_type: 'message.received', event_id: key, message: { ...full, inbox_id: inbox } });
        seen[key] = true; // only once it was handled, so a failed message is tried again next time
        n++;
      } catch (e) {
        note({ kind: 'poll-error', message: key, error: String(e).slice(0, 300) });
      }
      save();
    }
  }
  save();
  return n;
}

export function startPolling(inboxes: string[], everyMs = 60_000) {
  const tick = () => pollOnce(inboxes).catch((e) => note({ kind: 'poll-error', error: String(e).slice(0, 300) }));
  tick();
  setInterval(tick, everyMs);
}
