// Fixed rules that turn a raw capture into named recipients and a verdict.
// Published as the method in the README. The agent reads the output; it cannot change it.
import { registrable, vendorFor, type Role } from './roles.ts';
import type { Encoding } from './needles.ts';

export type Phase = 'load' | 'typing' | 'submit';
export type Consent = 'none' | 'refused' | 'accepted' | 'gpc';

export interface Hit {
  seq: number;
  t: number;
  phase: Phase;
  method: string;
  url: string;
  host: string;
  encoding: Encoding;
  where: 'url' | 'body' | 'header';
}

export interface Recipient {
  company: string;
  role: Role;
  hosts: string[];
  viaChain: string[]; // CNAME chain when the host was disguised
  encodings: Encoding[];
  phases: Phase[];
  beforeSubmit: boolean;
  leak: boolean;
  why: string;
}

export interface RunClass {
  recipients: Recipient[];
  leak: boolean;
  outsideCount: number;
}

export function classifyRun(
  shopHost: string,
  consent: Consent,
  hits: Hit[],
  chains: Record<string, string[]> = {},
): RunClass {
  const shopBase = registrable(shopHost);
  const by = new Map<string, Recipient>();
  for (const h of hits) {
    const chain = chains[h.host] ?? [h.host];
    // Who is it really? Check the host, then every CNAME target.
    let vendor = vendorFor(h.host);
    let via: string[] = [];
    if (!vendor || vendor.role === 'first-party') {
      for (const c of chain.slice(1)) {
        const v = vendorFor(c);
        if (v && v.role !== 'first-party') {
          vendor = v;
          via = chain;
          break;
        }
      }
    }
    let company: string;
    let role: Role;
    if (vendor) {
      company = vendor.company;
      role = vendor.role;
    } else if (registrable(h.host) === shopBase) {
      company = 'the shop itself';
      role = 'first-party';
    } else {
      company = registrable(h.host);
      role = 'unknown';
    }
    const key = company;
    let r = by.get(key);
    if (!r) {
      r = { company, role, hosts: [], viaChain: via, encodings: [], phases: [], beforeSubmit: false, leak: false, why: '' };
      by.set(key, r);
    }
    if (!r.hosts.includes(h.host)) r.hosts.push(h.host);
    if (!r.encodings.includes(h.encoding)) r.encodings.push(h.encoding);
    if (!r.phases.includes(h.phase)) r.phases.push(h.phase);
    if (h.phase !== 'submit') r.beforeSubmit = true;
    if (via.length && !r.viaChain.length) r.viaChain = via;
  }
  for (const r of by.values()) {
    if (r.role === 'ad-network' || r.role === 'identity') {
      if (consent === 'accepted') {
        r.why = 'sent after the visitor accepted cookies';
      } else {
        r.leak = true;
        r.why = consent === 'refused' ? 'sent after the visitor refused cookies' : consent === 'gpc' ? 'sent although the browser sent a Global Privacy Control signal' : 'sent with no consent asked or given';
      }
    } else if (r.role === 'shop-tool') {
      if (r.beforeSubmit) {
        r.leak = true;
        r.why = 'sent to an outside company before the visitor pressed submit';
      } else {
        r.why = "the shop's own mailing tool, after the visitor pressed submit";
      }
    } else if (r.role === 'unknown') {
      r.why = 'not in the published table, shown but never counted';
    } else {
      r.why = 'the shop itself or its host';
    }
  }
  const recipients = [...by.values()].sort((a, b) => Number(b.leak) - Number(a.leak) || a.company.localeCompare(b.company));
  return {
    recipients,
    leak: recipients.some((r) => r.leak),
    outsideCount: recipients.filter((r) => r.leak).length,
  };
}

export interface SelfCheck {
  verdict: 'UNSAFE' | 'SAFE' | 'MAYBE' | 'NOT_RUN';
  confirmed: string[]; // companies that leaked on every run
  maybe: string[]; // leaked on some runs only
  reason: string;
}

// Rule 2 of the spec: a leak counts only when every fresh run shows the same company.
export function selfCheck(runs: Array<RunClass | null>): SelfCheck {
  const done = runs.filter((r): r is RunClass => r !== null);
  if (done.length === 0) return { verdict: 'NOT_RUN', confirmed: [], maybe: [], reason: 'no run reached the sign-up box' };
  const sets = done.map((r) => new Set(r.recipients.filter((x) => x.leak).map((x) => x.company)));
  const all = new Set(sets.flatMap((s) => [...s]));
  const confirmed = [...all].filter((c) => sets.every((s) => s.has(c)));
  const maybe = [...all].filter((c) => !confirmed.includes(c));
  if (done.length < 2) {
    return { verdict: all.size ? 'MAYBE' : 'SAFE', confirmed: [], maybe: [...all], reason: 'only one run finished; a leak needs two' };
  }
  if (confirmed.length) return { verdict: 'UNSAFE', confirmed, maybe, reason: `same companies on ${done.length} of ${done.length} fresh runs` };
  if (maybe.length) return { verdict: 'MAYBE', confirmed, maybe, reason: 'seen on some runs only' };
  return { verdict: 'SAFE', confirmed, maybe, reason: `no outside company got the email on ${done.length} fresh runs` };
}
