// Follow a host's CNAME chain so a tracker hiding on the shop's own domain
// (for example khmms.allbirds.com) shows up as the company it really points to.
import { promises as dns } from 'node:dns';

export interface Unmasked {
  host: string;
  chain: string[]; // host, then each CNAME target in order
}

export type Resolver = (host: string) => Promise<string[]>;

const systemResolver: Resolver = async (host) => {
  try {
    return await dns.resolveCname(host);
  } catch {
    return [];
  }
};

export async function unmask(host: string, resolve: Resolver = systemResolver, maxDepth = 8): Promise<Unmasked> {
  const chain = [host.toLowerCase()];
  let cur = host.toLowerCase();
  for (let i = 0; i < maxDepth; i++) {
    const next = await resolve(cur);
    if (!next.length) break;
    const t = next[0].toLowerCase().replace(/\.$/, '');
    if (chain.includes(t)) break;
    chain.push(t);
    cur = t;
  }
  return { host: host.toLowerCase(), chain };
}
