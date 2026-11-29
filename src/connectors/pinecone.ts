// Shop policies and mail, searchable by meaning, through the Pinecone connector.
// All calls go through the "pinecone" connector; it routes /indexes/<name>/... to the index host.
import { call, callJson } from './gateway.ts';

const V = { 'X-Pinecone-Api-Version': '2026-07' };
const INDEX = process.env.TWINS_PINECONE_INDEX ?? 'twins';
// The connector only matches plain names, so namespaces keep to letters, digits and dashes.
const nsName = (ns: string) => ns.toLowerCase().replace(/[^a-z0-9-]/g, '-');

export const pine = {
  async createIndex(name = 'twins'): Promise<any> {
    return callJson('pinecone', '/indexes/create-for-model', {
      method: 'POST',
      headers: V,
      json: { name, cloud: 'aws', region: 'us-east-1', embed: { model: 'llama-text-embed-v2', field_map: { text: 'chunk_text' } } },
    });
  },
  async upsert(ns: string, records: Array<{ _id: string; chunk_text: string; [k: string]: string }>): Promise<void> {
    const body = records.map((r) => JSON.stringify(r)).join('\n');
    const res = await call('pinecone', `/indexes/${INDEX}/records/namespaces/${nsName(ns)}/upsert`, { method: 'POST', body, headers: { ...V, 'content-type': 'application/x-ndjson' } });
    if (!res.ok) throw new Error(`pinecone upsert -> ${res.status}: ${(await res.text()).slice(0, 200)}`);
  },
  // The connector allows /embed and /query: embed the question, then query by vector.
  async search(ns: string, text: string, topK = 5): Promise<Array<{ id: string; score: number; fields: Record<string, string> }>> {
    const e = await callJson('pinecone', '/embed', {
      method: 'POST',
      headers: V,
      json: { model: 'llama-text-embed-v2', parameters: { input_type: 'query', truncate: 'END' }, inputs: [{ text }] },
    });
    const vector = e.data?.[0]?.values;
    if (!vector) throw new Error('pinecone embed returned no vector');
    const r = await callJson('pinecone', `/indexes/${INDEX}/query`, { method: 'POST', headers: V, json: { namespace: nsName(ns), vector, topK, includeMetadata: true } });
    return (r.matches ?? []).map((m: any) => ({ id: m.id, score: m.score, fields: m.metadata ?? {} }));
  },

};

export function chunk(text: string, size = 900, overlap = 150): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  const out: string[] = [];
  for (let i = 0; i < clean.length; i += size - overlap) out.push(clean.slice(i, i + size));
  return out;
}
