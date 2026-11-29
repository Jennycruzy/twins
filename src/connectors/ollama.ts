// The agent's brain: an Ollama Cloud model called through the Sprites connector.
import { callJson } from './gateway.ts';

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
    const r = await callJson('ollama', '/api/chat', { method: 'POST', json: { model: this.name, messages, tools, stream: false, options: { temperature: 0.2 } } });
    return r.message as ChatMessage;
  }
  // One-shot text (letters, reading mail). No tools.
  async text(system: string, user: string): Promise<string> {
    const r = await callJson('ollama', '/api/chat', { method: 'POST', json: { model: this.name, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], stream: false, options: { temperature: 0.2 } } });
    return String(r.message?.content ?? '');
  }
  async tags(): Promise<string[]> {
    const r = await callJson('ollama', '/api/tags');
    return (r.models ?? []).map((m: any) => m.name);
  }
}
