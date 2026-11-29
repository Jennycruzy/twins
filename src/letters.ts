// Erasure demands, filled only from evidence fields and a fixed table of laws.
// The model never writes the legal text.

export interface Law {
  name: string;
  articles: string;
  recipientArticle: string;
  days: number;
}

export const LAWS: Record<'EU' | 'UK' | 'US-CA', Law> = {
  EU: { name: 'GDPR', articles: 'GDPR Articles 17(1)(d), 21(2) and ePrivacy Directive Article 5(3)', recipientArticle: 'GDPR Articles 17(2) and 19', days: 30 },
  UK: { name: 'UK GDPR', articles: 'UK GDPR Articles 17(1)(d), 21(2) and PECR regulation 6', recipientArticle: 'UK GDPR Articles 17(2) and 19', days: 30 },
  'US-CA': { name: 'CCPA', articles: 'California Civil Code §1798.105 (right to delete) and §1798.120 (right to opt out of sale and sharing)', recipientArticle: '§1798.105(c)', days: 45 },
};

export function lawFor(visitor: string): Law {
  if (/\bUK\b|GB/.test(visitor)) return LAWS.UK;
  if (/US|CA\b|California/.test(visitor)) return LAWS['US-CA'];
  return LAWS.EU;
}

export interface LetterFields {
  twinEmail: string;
  twinName: string;
  legalName: string;
  shopUrl: string;
  dateUtc: string;
  visitorCountry: string;
  consentAction: string;
  bannerShort: string;
  encoding: string;
  recipients: string;
  policyLines: string[];
  proofLink: string;
  law: Law;
}

export function fillLetter(f: LetterFields): { subject: string; text: string } {
  const banner = f.bannerShort ? ` ("${f.bannerShort.replace(/"/g, "'")}…")` : '';
  const text = `To the privacy team at ${f.legalName},

I signed up to your newsletter at ${f.shopUrl} with the address ${f.twinEmail} on ${f.dateUtc}, from ${f.visitorCountry}. Before typing it I ${f.consentAction} on your cookie banner${banner}.

Your site then sent this address (${f.encoding}) to: ${f.recipients}.
${f.policyLines.join('\n')}
Evidence (network log, hashes, screenshots and run record): ${f.proofLink}

Under ${f.law.articles} I ask you to:
1. erase all personal data you hold about ${f.twinEmail};
2. tell every company listed above to erase it too (${f.law.recipientArticle});
3. stop sharing it for advertising.
Please confirm within ${f.law.days} days.

${f.twinName}
`;
  return { subject: `Erasure request for ${f.twinEmail}`, text };
}
