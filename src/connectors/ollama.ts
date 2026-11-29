// The agent's brain: an Ollama Cloud model called through the Sprites connector.
import { callJson } from './gateway.ts';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Every model call is written to a spend ledger. TWINS_MAX_CALLS / TWINS_MAX_TOKENS are hard limits
// over the whole ledger: once reached, no more model calls are made until the owner raises them.
const LEDGER = join(process.env.TWINS_EVIDENCE ?? 'evidence', '_spend.jsonl');
let totals: { calls: number; tokens: number } | null = null;
function spent() {
  if (totals) return totals;
  totals = { calls: 0, tokens: 0 };
  if (existsSync(LEDGER)) for (const l of readFileSync(LEDGER, 'utf8').split('\n')) {
    if (!l) continue;
    const x = JSON.parse(l);
    totals.calls++;
    totals.tokens += (x.in ?? 0) + (x.out ?? 0);
  }
  return totals;
}
export class OverBudget extends Error {}
export function budgetLeft(): { calls: number; tokens: number } {
  const t = spent();
  return { calls: Number(process.env.TWINS_MAX_CALLS ?? Infinity) - t.calls, tokens: Number(process.env.TWINS_MAX_TOKENS ?? Infinity) - t.tokens };
}
async function metered(model: string, kind: string, json: object): Promise<any> {
  const left = budgetLeft();
  if (left.calls <= 0 || left.tokens <= 0) throw new OverBudget(`spending limit reached (${spent().calls} calls, ${spent().tokens} tokens)`);
  const r = await callJson('ollama', '/api/chat', { method: 'POST', json });
  const e = { t: new Date().toISOString(), model, kind, in: r.prompt_eval_count ?? 0, out: r.eval_count ?? 0 };
  mkdirSync(dirname(LEDGER), { recursive: true });
  appendFileSync(LEDGER, JSON.stringify(e) + '\n');
  const t = spent();
  t.calls++;
  t.tokens += e.in + e.out;
  return r;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: Array<{ function: { name: string; arguments: Record<string, unknown> } }>;
  tool_name?: string;
}

export interface ToolSpec {
  type: 'function';
  function: { name: string; description: string; parameters: object };
}

export interface Model {
  name: string;
  chat(messages: ChatMessage[], tools: ToolSpec[]): Promise<ChatMessage>;
}

export const MODEL = process.env.TWINS_MODEL ?? 'gpt-oss:120b';

export class OllamaModel implements Model {
  name: string;
  constructor(name = MODEL) {
    this.name = name;
  }
  async chat(messages: ChatMessage[], tools: ToolSpec[]): Promise<ChatMessage> {
    const r = await metered(this.name, 'chat', { model: this.name, messages, tools, stream: false, options: { temperature: 0.2 } });
    return r.message as ChatMessage;
  }
  // One-shot text (letters, reading mail). No tools.
  async text(system: string, user: string): Promise<string> {
    const r = await metered(this.name, 'text', { model: this.name, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], stream: false, options: { temperature: 0.2 } });
    return String(r.message?.content ?? '');
  }
  async tags(): Promise<string[]> {
    const r = await callJson('ollama', '/api/tags');
    return (r.models ?? []).map((m: any) => m.name);
  }
}
