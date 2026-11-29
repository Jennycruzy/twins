import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('no model call is made once the spending limit is reached', async () => {
  const ev = mkdtempSync(join(tmpdir(), 'twins-spend-'));
  writeFileSync(join(ev, '_spend.jsonl'), [1, 2, 3].map(() => JSON.stringify({ in: 1000, out: 50 })).join('\n') + '\n');
  process.env.TWINS_EVIDENCE = ev;
  process.env.TWINS_MAX_CALLS = '3';
  const { OllamaModel, OverBudget, budgetLeft } = await import('../src/connectors/ollama.ts');
  assert.equal(budgetLeft().calls, 0);
  // It must refuse before reaching the gateway (which would fail differently outside a Sprite).
  await assert.rejects(new OllamaModel('x').text('a', 'b'), (e) => e instanceof OverBudget);
  delete process.env.TWINS_MAX_CALLS;
});
