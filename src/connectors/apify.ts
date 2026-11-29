// Crawl each shop's privacy, cookie and contact pages with Apify's Website Content Crawler.
import { callJson } from './gateway.ts';

export interface Page { url: string; title: string; text: string }

export async function crawlPolicies(shopUrl: string, maxPages = 12): Promise<Page[]> {
  const base = new URL(shopUrl).origin;
  const run = await callJson('apify', '/v2/actors/apify~website-content-crawler/runs', {
    method: 'POST',
    json: {
      // The homepage plus the addresses most shops use for these pages; ones that do not exist simply fail.
      startUrls: [base + '/', ...['/policies/privacy-policy', '/pages/privacy-policy', '/pages/privacy', '/privacy', '/privacy-policy', '/legal/privacy', '/pages/cookie-policy', '/cookie-policy', '/pages/contact', '/contact'].map((x) => base + x)].map((url) => ({ url })),
      includeUrlGlobs: [{ glob: `${base}/**/*privacy*` }, { glob: `${base}/**/*cookie*` }, { glob: `${base}/**/*contact*` }, { glob: `${base}/**/*legal*` }, { glob: `${base}/**/policies/**` }],
      maxCrawlPages: maxPages,
      maxCrawlDepth: 2,
      crawlerType: 'cheerio',
      saveMarkdown: false,
    },
  });
  const id = run.data?.id;
  let status = run.data?.status;
  let dataset = run.data?.defaultDatasetId;
  for (let i = 0; i < 90 && !['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(status); i++) {
    await new Promise((r) => setTimeout(r, 4000));
    const r = await callJson('apify', `/v2/actor-runs/${id}`);
    status = r.data?.status;
    dataset = r.data?.defaultDatasetId ?? dataset;
  }
  if (status !== 'SUCCEEDED') throw new Error(`policy crawl ${status ?? 'did not start'}`);
  const items = await callJson<any[]>('apify', `/v2/datasets/${dataset}/items?clean=true`);
  return (Array.isArray(items) ? items : [])
    .filter((x) => x.url !== base + '/' && x.text)
    .map((x) => ({ url: x.url, title: x.metadata?.title ?? '', text: String(x.text) }));
}

// Facts the letter needs, pulled from crawled text by fixed patterns (the model may add, never replace).
export function facts(pages: Page[]): { privacyEmails: string[]; otherEmails: string[]; policyUrl: string } {
  const privacy = new Set<string>();
  const other = new Set<string>();
  for (const p of pages) for (const m of p.text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) {
    const e = m[0].toLowerCase().replace(/\.$/, '');
    if (/privacy|dpo|dataprotection|data-protection|gdpr|legal|compliance/.test(e)) privacy.add(e);
    else other.add(e);
  }
  const policy = pages.find((p) => /privacy/i.test(p.url)) ?? pages[0];
  return { privacyEmails: [...privacy], otherEmails: [...other].slice(0, 5), policyUrl: policy?.url ?? '' };
}
