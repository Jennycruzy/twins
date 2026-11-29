// The fixed, published table of who receives what. A recipient's role decides whether
// a capture is a leak. The model never edits this table; it ships in the repo.

export type Role = 'first-party' | 'shop-tool' | 'ad-network' | 'identity' | 'unknown';

export interface Vendor {
  company: string;
  role: Role;
  suffixes: string[];
}

export const ROLES_VERSION = '1';

export const VENDORS: Vendor[] = [
  // Ad networks
  { company: 'Meta (Facebook)', role: 'ad-network', suffixes: ['facebook.com', 'facebook.net', 'fbcdn.net', 'instagram.com'] },
  { company: 'TikTok', role: 'ad-network', suffixes: ['tiktok.com', 'tiktokw.us', 'tiktokv.com', 'byteoversea.com', 'ttwstatic.com'] },
  { company: 'Pinterest', role: 'ad-network', suffixes: ['pinterest.com', 'pinimg.com', 'pinterest.co.uk'] },
  { company: 'Snap', role: 'ad-network', suffixes: ['snapchat.com', 'sc-static.net'] },
  { company: 'AppLovin', role: 'ad-network', suffixes: ['applovin.com', 'axon.ai'] },
  { company: 'X (Twitter)', role: 'ad-network', suffixes: ['twitter.com', 'ads-twitter.com', 't.co', 'x.com'] },
  { company: 'Reddit', role: 'ad-network', suffixes: ['reddit.com', 'redditstatic.com'] },
  { company: 'Google Ads', role: 'ad-network', suffixes: ['doubleclick.net', 'googleadservices.com', 'googlesyndication.com', 'google-analytics.com', 'googletagmanager.com', 'analytics.google.com'] },
  { company: 'Microsoft Ads', role: 'ad-network', suffixes: ['bat.bing.com', 'clarity.ms'] },
  { company: 'Criteo', role: 'ad-network', suffixes: ['criteo.com', 'criteo.net'] },
  { company: 'Taboola', role: 'ad-network', suffixes: ['taboola.com'] },
  { company: 'Outbrain', role: 'ad-network', suffixes: ['outbrain.com'] },
  { company: 'Amazon Ads', role: 'ad-network', suffixes: ['amazon-adsystem.com'] },
  { company: 'The Trade Desk', role: 'ad-network', suffixes: ['adsrvr.org'] },
  // Identity and data
  { company: 'LiveRamp', role: 'identity', suffixes: ['rlcdn.com', 'liveramp.com', 'pippio.com'] },
  { company: 'an identity-graph domain', role: 'identity', suffixes: ['identitygraphdata.com'] },
  { company: 'Dynamic Yield', role: 'identity', suffixes: ['dynamicyield.com', 'dy-api.com', 'dy-api.eu'] },
  { company: 'Elevar', role: 'identity', suffixes: ['getelevar.com', 'elevar.io'] },
  { company: 'Retention.com', role: 'identity', suffixes: ['retention.com'] },
  { company: 'Exponea', role: 'identity', suffixes: ['exponea.com'] },
  { company: 'ID5', role: 'identity', suffixes: ['id5-sync.com'] },
  // The shop's own email and CRM tools (processors). Not a leak after submit.
  { company: 'Attentive', role: 'shop-tool', suffixes: ['attentivemobile.com', 'attn.tv', 'attntags.com'] },
  { company: 'Klaviyo', role: 'shop-tool', suffixes: ['klaviyo.com', 'kmail-lists.com'] },
  { company: 'Segment', role: 'shop-tool', suffixes: ['segment.io', 'segment.com'] },
  { company: 'HubSpot', role: 'shop-tool', suffixes: ['hubspot.com', 'hsforms.com', 'hs-scripts.com'] },
  { company: 'Bloomreach', role: 'shop-tool', suffixes: ['bloomreach.com', 'bloomreach.co'] },
  { company: 'Omnisend', role: 'shop-tool', suffixes: ['omnisend.com', 'omnisrc.com'] },
  { company: 'Postscript', role: 'shop-tool', suffixes: ['postscript.io'] },
  { company: 'Yotpo', role: 'shop-tool', suffixes: ['yotpo.com'] },
  { company: 'Mailchimp', role: 'shop-tool', suffixes: ['list-manage.com', 'mailchimp.com', 'chimpstatic.com'] },
  { company: 'Braze', role: 'shop-tool', suffixes: ['braze.com', 'braze.eu'] },
  { company: 'Iterable', role: 'shop-tool', suffixes: ['iterable.com'] },
  { company: 'Sailthru', role: 'shop-tool', suffixes: ['sailthru.com'] },
  // Hosting and CDNs act for the shop.
  { company: 'Shopify (the shop host)', role: 'first-party', suffixes: ['myshopify.com', 'shopify.com', 'shopifysvc.com', 'shopifycdn.com'] },
  { company: 'Akamai (the shop host)', role: 'first-party', suffixes: ['edgekey.net', 'akadns.net', 'akamaiedge.net', 'akamaihd.net'] },
  { company: 'CloudFront (the shop host)', role: 'first-party', suffixes: ['cloudfront.net'] },
  { company: 'Fastly (the shop host)', role: 'first-party', suffixes: ['fastly.net', 'fastlylb.net'] },
  { company: 'Optimizely (the shop host)', role: 'first-party', suffixes: ['episerver.net'] },
];

export function registrable(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, '').split('.');
  const twoLevel = ['co.uk', 'com.au', 'co.nz', 'com.br', 'co.jp', 'org.uk'];
  const last2 = parts.slice(-2).join('.');
  if (twoLevel.includes(last2) && parts.length >= 3) return parts.slice(-3).join('.');
  return last2;
}

export function vendorFor(host: string): Vendor | null {
  const h = host.toLowerCase().replace(/\.$/, '');
  for (const v of VENDORS) {
    for (const s of v.suffixes) {
      if (h === s || h.endsWith('.' + s)) return v;
    }
  }
  return null;
}
