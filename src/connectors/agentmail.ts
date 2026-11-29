// Twin inboxes and letters, through the AgentMail connector.
import { callJson } from './gateway.ts';

export interface Inbox { inbox_id: string; email: string; display_name?: string }

export const mail = {
  async createInbox(username: string, displayName: string): Promise<Inbox> {
    return callJson('agentmail', '/v0/inboxes', { method: 'POST', json: { username, display_name: displayName } });
  },
  async list(inbox: string, after?: string): Promise<any[]> {
    const q = new URLSearchParams({ limit: '50' });
    if (after) q.set('after', after);
    const r = await callJson('agentmail', `/v0/inboxes/${encodeURIComponent(inbox)}/messages?${q}`);
    return r.messages ?? [];
  },
  async get(inbox: string, id: string): Promise<any> {
    return callJson('agentmail', `/v0/inboxes/${encodeURIComponent(inbox)}/messages/${encodeURIComponent(id)}`);
  },
  async send(inbox: string, to: string | string[], subject: string, text: string): Promise<{ message_id: string; thread_id: string }> {
    return callJson('agentmail', `/v0/inboxes/${encodeURIComponent(inbox)}/messages/send`, { method: 'POST', json: { to, subject, text } });
  },
  async reply(inbox: string, id: string, text: string): Promise<{ message_id: string; thread_id: string }> {
    return callJson('agentmail', `/v0/inboxes/${encodeURIComponent(inbox)}/messages/${encodeURIComponent(id)}/reply`, { method: 'POST', json: { text } });
  },
  async webhook(inbox: string, url: string): Promise<any> {
    return callJson('agentmail', `/v0/inboxes/${encodeURIComponent(inbox)}/webhooks`, { method: 'POST', json: { url, event_types: ['message.received'] } });
  },
};
