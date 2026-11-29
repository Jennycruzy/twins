// Every way a shop's code might write an email address into a request.
// The recorder looks for all of them; a match names the encoding it found.
import { createHash } from 'node:crypto';

export type Encoding = 'plain' | 'url-encoded' | 'base64' | 'base64url' | 'md5' | 'sha1' | 'sha256';

export interface Needle {
  encoding: Encoding;
  value: string;
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hash(algo: string, s: string): string {
  return createHash(algo).update(s).digest('hex');
}

export function needlesFor(email: string): Needle[] {
  const e = normaliseEmail(email);
  const b64 = Buffer.from(e).toString('base64').replace(/=+$/, '');
  const b64url = b64.replace(/\+/g, '-').replace(/\//g, '_');
  const list: Needle[] = [
    { encoding: 'plain', value: e },
    { encoding: 'url-encoded', value: encodeURIComponent(e).toLowerCase() },
    { encoding: 'base64', value: b64 },
    { encoding: 'md5', value: hash('md5', e) },
    { encoding: 'sha1', value: hash('sha1', e) },
    { encoding: 'sha256', value: hash('sha256', e) },
  ];
  if (b64url !== b64) list.push({ encoding: 'base64url', value: b64url });
  return list;
}

// Hashes are matched case-insensitively (some pixels upper-case them); base64 is case-sensitive.
export function findNeedle(blob: string, needles: Needle[]): Needle | null {
  const lower = blob.toLowerCase();
  let decoded = '';
  try {
    decoded = decodeURIComponent(blob).toLowerCase();
  } catch {
    decoded = lower;
  }
  // Longest first, so a sha256 hit is not reported as something shorter by accident.
  const ordered = [...needles].sort((a, b) => b.value.length - a.value.length);
  for (const n of ordered) {
    if (n.encoding === 'base64' || n.encoding === 'base64url') {
      if (blob.includes(n.value)) return n;
    } else if (lower.includes(n.value) || decoded.includes(n.value)) {
      return n;
    }
  }
  return null;
}
