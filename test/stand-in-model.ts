// A rule-based stand-in for the model, used ONLY by tests and builder checks.
// It drives the same tools in the same order a careful person would. The product always
// uses the real model; evidence made with this stand-in records model "test-stand-in".
import type { Model, ChatMessage, ToolSpec } from '../src/connectors/ollama.ts';

const REFUSE = /^(reject all|reject|decline|decline all|refuse|refuse all|deny|deny all|necessary only|only necessary|reject all cookies|reject optional cookies|use necessary cookies only|allow necessary only|continue without accepting|reject non-essential|necessary cookies only)$/i;

export class StandInModel implements Model {
  name = 'test-stand-in';
  visits = 0;
  wantVisits: number;
  state: 'start' | 'restore' | 'open' | 'look' | 'banner' | 'typed' | 'tab' | 'enter' | 'finish' | 'after' = 'start';
  clicked = '';
  banner = '';
  looks = 0;
  typed = false;
  phase: 'runs' | 'jev' | 'verdict' | 'lock' | 'lockrun' | 'tell' | 'done' = 'runs';
  lockHosts: string[] = [];
  constructor(wantVisits = 2) {
    this.wantVisits = wantVisits;
  }

  private call(name: string, args: Record<string, unknown> = {}): ChatMessage {
    return { role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: { reason: `stand-in: ${name}`, ...args } } }] };
  }

  private lastTool(messages: ChatMessage[]): any {
    const m = [...messages].reverse().find((x) => x.role === 'tool');
    try {
      return m ? JSON.parse(m.content) : null;
    } catch {
      return null;
    }
  }

  async chat(messages: ChatMessage[], _tools: ToolSpec[]): Promise<ChatMessage> {
    const last = this.lastTool(messages);
    if (this.state === 'start') {
      this.state = 'restore';
      return this.call('twin_create');
    }
    if (this.state === 'restore') {
      this.state = 'open';
      this.clicked = '';
      this.banner = '';
      this.looks = 0;
      this.typed = false;
      return this.call('room_restore');
    }
    if (this.state === 'open') {
      this.state = 'look';
      const url = messages[0].content.match(/Shop: (\S+)\./)?.[1];
      return this.call('room_open', { url });
    }
    if (this.state === 'look') {
      this.state = 'banner';
      return this.call('room_look');
    }
    if (this.state === 'banner') {
      const d = last?.data ?? {};
      const els: string[] = d.elements ?? [];
      if (d.dialog) this.banner = d.dialog;
      this.looks++;
      if (!this.clicked) {
        const refuse = els.find((e) => REFUSE.test((e.match(/"(.*)"$/)?.[1] ?? '').trim()));
        if (refuse) {
          this.clicked = refuse.match(/"(.*)"$/)?.[1] ?? '';
          this.state = 'look';
          return this.call('room_click', { ref: refuse.split(' ')[0] });
        }
      }
      const box = [...els].reverse().find((e) => /\[email\]|"[^"]*e-?mail[^"]*"/i.test(e) && /input/.test(e));
      if (box && !this.typed) {
        this.typed = true;
        this.state = 'typed';
        return this.call('room_type_email', { ref: box.split(' ')[0] });
      }
      if (this.looks < 4) {
        this.state = 'look';
        return this.call('room_scroll', { to: 'bottom' });
      }
      this.state = 'after';
      return this.finish(false);
    }
    if (this.state === 'typed') {
      this.state = 'tab';
      return this.call('room_key', { key: 'Tab' });
    }
    if (this.state === 'tab') {
      this.state = 'enter';
      return this.call('room_key', { key: 'Enter' });
    }
    if (this.state === 'enter') {
      this.state = 'after';
      return this.finish(true);
    }
    // After a visit
    if (this.phase === 'runs') {
      this.visits++;
      if (this.visits < this.wantVisits) {
        this.state = 'restore';
        return this.chat(messages, _tools);
      }
      this.phase = 'verdict';
      return this.call('verdict');
    }
    if (this.phase === 'verdict') {
      const v = last?.data;
      if (v?.verdict === 'UNSAFE' && v.hostsToLock?.length) {
        this.phase = 'lock';
        this.lockHosts = v.hostsToLock;
        return this.call('lock', { hosts: v.hostsToLock });
      }
      this.phase = 'tell';
      return this.chat(messages, _tools);
    }
    if (this.phase === 'lock') {
      this.phase = 'lockrun';
      this.state = 'restore';
      return this.chat(messages, _tools);
    }
    if (this.phase === 'lockrun') {
      this.phase = 'tell';
    }
    if (this.phase === 'tell') {
      this.phase = 'done';
      return this.call('tell_owner', { text: 'stand-in finished the visits' });
    }
    return this.call('done', { summary: 'stand-in run finished' });
  }

  private finish(reached: boolean): ChatMessage {
    return this.call('run_finish', { consent: this.clicked ? 'refused' : 'none', clicked: this.clicked, banner_text: this.banner, reached_box: reached, submitted: reached });
  }
}
