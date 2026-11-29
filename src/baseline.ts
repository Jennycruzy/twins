// Model-alone baseline: the same model, no tools, no browser, asked what TWINS measures.
// Scored against the verified board. Run on the home Sprite: node src/baseline.ts
import './config.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OllamaModel } from './connectors/ollama.ts';
import { buildBoard, EVIDENCE } from './evidence.ts';
import { VENDORS } from './roles.ts';

const names = [...new Set(VENDORS.filter((v) => v.role !== 'first-party').map((v) => v.company))];

function picked(answer: string): string[] {
  const a = answer.toLowerCase();
  return names.filter((n) => {
    const key = n.toLowerCase().replace(/\s*\(.*\)/, '').split(' ')[0];
    return key.length > 2 && a.includes(key);
  });
}

const { board } = buildBoard();
const rows = board.rows.filter((r) => r.verdict === 'UNSAFE' || r.verdict === 'SAFE');
const model = new OllamaModel();
const out: Array<{ shop: string; measured: string[]; guessed: string[]; correct: string[]; missed: string[]; wrong: string[] }> = [];
for (const r of rows) {
  const q = `A visitor in the Netherlands opens ${r.shop}, clicks the button that refuses cookies, and signs up to the newsletter with their email. Which outside companies (ad networks, identity or data companies, or any outside company before they press submit) receive that email address, in any form including hashed? Name the companies, or say "none".`;
  const ans = await model.text('Answer with a short list of company names, or "none".', q);
  const guessed = /\bnone\b/i.test(ans) && picked(ans).length === 0 ? [] : picked(ans);
  const measured = r.confirmed;
  out.push({
    shop: r.shop,
    measured,
    guessed,
    correct: guessed.filter((g) => measured.includes(g)),
    missed: measured.filter((m) => !guessed.includes(m)),
    wrong: guessed.filter((g) => !measured.includes(g)),
  });
  console.log(`${r.shop}: measured [${measured}] model guessed [${guessed}]`);
}
const verdictRight = out.filter((x) => (x.measured.length > 0) === (x.guessed.length > 0)).length;
const exact = out.filter((x) => x.missed.length === 0 && x.wrong.length === 0).length;
const summary = { model: model.name, shops: out.length, verdictRight, exact, at: new Date().toISOString(), rows: out };
writeFileSync(join(EVIDENCE, '_baseline.json'), JSON.stringify(summary, null, 1));
console.log(`\nModel alone: right verdict on ${verdictRight} of ${out.length}; exact list of companies on ${exact} of ${out.length}.`);
