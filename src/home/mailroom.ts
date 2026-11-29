// Mail in. Two kinds of inbox:
//  - the front door (TWINS_FRONT_INBOX): people write "check allbirds.com"; the agent answers by email.
//  - twin inboxes: mail a shop sends to a twin. Receipts are forwarded by replying in the owner's own
//    thread with the front door (so the owner's real address is never stored anywhere in TWINS),
//    marketing is held, and mail from a company the twin never met is evidence the address travelled.
import { appendFileSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mail } from '../connectors/agentmail.ts';
import { OllamaModel } from '../connectors/ollama.ts';
import { pine } from '../connectors/pinecone.ts';
import { loadCases, EVIDENCE } from '../evidence.ts';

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
  seen.add(payload.event_id);
  const m = payload.message ?? {};
  const inbox: string = m.inbox_id;
  const from: string = String(m.from_ ?? m.from ?? '');
  const subject: string = String(m.subject ?? '');
  const text: string = String(m.extracted_text ?? m.text ?? '').slice(0, 6000);
  if (inbox === FRONT) return frontDoor(m.message_id, from, subject, text);
  const to: string[] = Array.isArray(m.to) ? m.to.map(String) : [String(m.to ?? '')];
  return twinMail(inbox, m.message_id, from, subject, text, to);
}

async function frontDoor(id: string, from: string, subject: string, text: string) {
  const { normaliseShop, startGoal } = await import('./server.ts');
  const words = `${subject} ${text}`.match(/[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [];
  const shop = words.map(normaliseShop).find(Boolean);
  note({ kind: 'front', from_domain: from.split('@')[1], subject, shop });
  // The first person to write keeps this thread as their forwarding line. Only the message id is kept.
  if (!existsSync(OWNER) && /\b(start|protect me)\b/i.test(`${subject} ${text}`)) {
    writeFileSync(OWNER, JSON.stringify({ messageId: id, since: new Date().toISOString() }));
    if (!shop) {
      await mail.reply(FRONT, id, 'Done. Receipts your twins receive will come to you in this thread. Send me any shop, like "check allbirds.com".');
      return;
    }
  }
  if (!shop) {
    await mail.reply(FRONT, id, 'Send me a shop\'s website, like "check allbirds.com", and I will send a twin there first and tell you who gets your email.');
    return;
  }
  await mail.reply(FRONT, id, `On it. A twin is going to ${new URL(shop).hostname} now. I'll write back in a few minutes.`);
  const said: string[] = [];
  const l = startGoal(shop, `Is it safe to sign up to ${new URL(shop).hostname}? Protect me there.`, (t) => said.push(t));
  const public_ = process.env.TWINS_PUBLIC_URL ?? '';
  const wait = async () => {
    while (!l.done) await new Promise((r) => setTimeout(r, 3000));
    const proof = l.caseId ? `${public_}/case/${new URL(shop).hostname.replace(/^www\./, '')}/${l.caseId}` : '';
    await mail.reply(FRONT, id, `${said.join('\n\n') || 'The twin could not finish this time.'}\n\nProof: ${proof}`);
  };
  wait().catch((e) => note({ kind: 'front-error', error: String(e) }));
}

// One fixed question to the model, answered with one word from a fixed list.
async function classify(question: string, options: string[]): Promise<string> {
  const out = await new OllamaModel().text(`Answer with exactly one word from this list: ${options.join(', ')}.`, question);
  const w = out.trim().toLowerCase().replace(/[^a-z_]/g, '');
  return options.find((o) => w.startsWith(o)) ?? options[options.length - 1];
}

async function twinMail(inbox: string, id: string, from: string, subject: string, text: string, toAddrs: string[]) {
  // The address the mail was sent to names the shop: base+<shop>-<code>@agentmail.to.
  const c = loadCases().reverse().find(({ c }) => c.twin.email && toAddrs.some((t) => t.toLowerCase().includes(c.twin.email.toLowerCase())));
  const shop = c?.c.shop ?? 'the shop';
  const fromDomain = from.split('@')[1]?.replace(/>.*/, '') ?? '';
  const who = await classify(`This address was only ever given to ${shop}. A message arrived from the domain "${fromDomain}" with subject "${subject}". Text: "${text.slice(0, 1500)}". Is the sender the shop itself (or its own mail service), a stranger (a different company), or a scam?`, ['shop', 'stranger', 'scam']);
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
    await mail.reply(FRONT, messageId, `Your twin at ${shop} got this. Forwarding it to you.\n\nFrom: ${fromDomain}\nSubject: ${subject}\n\n${text}`);
    forwarded = true;
  }
  if (who !== 'shop' && existsSync(OWNER)) {
    const { messageId } = JSON.parse(readFileSync(OWNER, 'utf8'));
    await mail.reply(FRONT, messageId, `Your twin address for ${shop} just got mail from ${fromDomain} ("${subject}"), a company you never gave it to.${commonBuyer ? ' ' + commonBuyer + '.' : ''} That is proof the address travelled.`);
  }
  note({ kind: 'twin', inbox, shop, from_domain: fromDomain, subject, who, mailKind: kind, forwarded, commonBuyer, judgedBy: 'model' });
}
