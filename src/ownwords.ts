// "In their own words": the sentence in a shop's own privacy policy that the network capture contradicts.
// Found by meaning in the policy pages the agent indexed (Pinecone), then cut to one exact sentence.
// No model writes or changes these words; they are copied from the shop's page, with its URL.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pine } from './connectors/pinecone.ts';

export interface OwnWords {
  quotes: Array<{ text: string; url: string; about: 'gpc' | 'reject' | 'consent' }>;
  notNamed: string[]; // recipients the policy never names
  checkedAt: string;
}

const KINDS: Array<{ about: OwnWords['quotes'][number]['about']; query: string; must: RegExp }> = [
  { about: 'gpc', query: 'Global Privacy Control browser signal opt out of sale or sharing and targeted advertising', must: /Global Privacy Control|GPC|opt-out preference signal/i },
  { about: 'reject', query: 'if you reject or block cookies tracking will stop', must: /(reject|refuse|decline|block)[^.]{0,80}cookies|cookies[^.]{0,80}(reject|refuse|decline)/i },
  { about: 'consent', query: 'we will only share your personal information with your consent', must: /consent/i },
];

// Sentences from a chunk; chunks start and end mid-sentence, so the ragged ends are dropped.
export function sentences(chunk: string): string[] {
  // Split at sentence ends and before numbered headings ("6.", "6.3 With Your Consent.").
  const parts = chunk.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z]|\d+(?:\.\d+)*\.?\s)/);
  return parts
    .slice(1, -1)
    .map((x) => x.trim())
    .filter((x) => !/^\d+(\.\d+)*\.?(\s|$)/.test(x)) // headings are not sentences
    .map((x) => x.replace(/^(?:[A-Z][a-z]+ ){1,4}(?=(?:Please|We|You|If|Our|This)\b)/, '')) // a heading run into the sentence
    .filter((x) => x.length > 30 && x.length < 400);
}

// Only companies that really got her email count; the agent's search words for other names do not.
export function notNamedFrom(policyLines: Record<string, string>, confirmed?: string[]): string[] {
  const out: string[] = [];
  for (const [who, line] of Object.entries(policyLines ?? {})) {
    if (!/does not name/.test(line)) continue;
    if (!confirmed) { out.push(who); continue; }
    const w = who.toLowerCase().split(/[\s-]+/)[0];
    // Shown under the recipient's own name, as the capture names it.
    const match = confirmed.find((c) => c.toLowerCase().split(/[\s()-]+/).includes(w) || c.toLowerCase().startsWith(w));
    if (match && !out.includes(match)) out.push(match);
  }
  return out;
}

export async function findOwnWords(shop: string, caseDir: string): Promise<OwnWords> {
  const outcome = existsSync(join(caseDir, 'outcome.json')) ? JSON.parse(readFileSync(join(caseDir, 'outcome.json'), 'utf8')) : {};
  const quotes: OwnWords['quotes'] = [];
  for (const k of KINDS) {
    const hits = await pine.search(`policy-${shop}`, k.query, 4).catch(() => []);
    for (const h of hits) {
      const s = sentences(String(h.fields.chunk_text ?? '')).find((x) => k.must.test(x));
      if (s) {
        quotes.push({ text: s, url: String(h.fields.url ?? ''), about: k.about });
        break;
      }
    }
  }
  const cf = existsSync(join(caseDir, 'case.json')) ? JSON.parse(readFileSync(join(caseDir, 'case.json'), 'utf8')) : {};
  const w: OwnWords = { quotes, notNamed: notNamedFrom(outcome.policyLines, cf.verdict?.confirmed), checkedAt: new Date().toISOString() };
  writeFileSync(join(caseDir, 'ownwords.json'), JSON.stringify(w, null, 1));
  return w;
}
