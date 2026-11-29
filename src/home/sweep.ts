// The agent's own schedule: a queue of shops it works through one goal at a time, re-testing
// leakers sooner than clean shops. Run as `node src/home/sweep.ts shops/us-dtc.txt` on the home Sprite.
import '../config.ts';
import { readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { Agent } from '../agent/agent.ts';
import { OllamaModel } from '../connectors/ollama.ts';
import { SpriteRoom, LocalRoom, type Room } from '../room/client.ts';
import { loadCases, EVIDENCE } from '../evidence.ts';

const lists = process.argv.slice(2);
const shops = lists.flatMap((f) => readFileSync(f, 'utf8').split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#')));
const spec = process.env.TWINS_ROOMS ?? 'local';
const room: Room = spec === 'local' ? new LocalRoom() : new SpriteRoom(spec.split(',')[0].split(':')[0], spec.split(',')[0].split(':')[1]);
const skipHours = Number(process.env.TWINS_SWEEP_SKIP_HOURS ?? 20);

const recent = new Map<string, number>();
for (const { c } of loadCases()) {
  // Failed attempts (the agent never reached a visit) do not count as tested.
  if (c.runs.length) recent.set(c.shop, Math.max(recent.get(c.shop) ?? 0, Date.parse(c.finishedAt)));
}

for (const s of shops) {
  const url = s.startsWith('http') ? s : `https://${s}/`;
  const shop = new URL(url).hostname.replace(/^www\./, '');
  const last = recent.get(shop);
  if (last && Date.now() - last < skipHours * 3600_000) continue;
  const t0 = Date.now();
  try {
    const a = new Agent({ model: new OllamaModel(), room, shopUrl: url, goal: `Check ${shop} for the Leak Board: is it safe to sign up?`, visitor: process.env.TWINS_VISITOR ?? 'NL (EU)', maxSteps: 60 });
    const c = await a.run();
    const line = { t: new Date().toISOString(), shop, verdict: c.verdict.verdict, confirmed: c.verdict.confirmed, lock: c.lock?.result ?? '', minutes: Math.round((Date.now() - t0) / 6000) / 10 };
    console.log(JSON.stringify(line));
    appendFileSync(join(EVIDENCE, '_sweep.jsonl'), JSON.stringify(line) + '\n');
  } catch (e) {
    console.log(JSON.stringify({ shop, error: String((e as Error).message ?? e).slice(0, 300) }));
  } finally {
    await room.unlock().catch(() => {});
  }
}
