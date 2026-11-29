#!/usr/bin/env node
// twins verify        recompute every verdict and board number from evidence/, fail on any change
// twins board         print the board
// twins run <shop>    send a twin (needs the model connector, so it runs on the home Sprite)
// twins box-file      file every finished case in the owner's Box (home Sprite only)
// twins verify --box  also download every Box copy and check it against its recorded hash
import { buildBoard, EVIDENCE } from '../src/evidence.ts';

const [cmd, ...rest] = process.argv.slice(2);

if (cmd === 'verify' || cmd === 'board') {
  const t0 = performance.now();
  const { board, problems } = buildBoard(process.env.TWINS_EVIDENCE ?? EVIDENCE);
  if (cmd === 'board' || process.argv.includes('--table')) {
    for (const r of board.rows) console.log(`${r.verdict.padEnd(8)} ${r.shop.padEnd(28)} ${r.confirmed.join(', ') || '-'}  [${r.consent}; ${r.lock || 'no lock'}]`);
  }
  console.log(`\n${board.shopsTested} shops, ${board.shopsReached} reached the sign-up box, ${board.unsafe} unsafe, ${board.safe} safe, ${board.maybe} maybe, ${board.notRun} not run; lock stopped ${board.locksClean} of ${board.locksTried} leaks.`);
  if (problems.length) {
    console.log(`\nFAILED: ${problems.length} problems`);
    for (const p of problems.slice(0, 40)) console.log(`  ${p.where}: ${p.what}`);
    process.exit(1);
  }
  if (process.argv.includes('--box')) {
    const { checkBox } = await import('../src/connectors/box.ts');
    const { loadCases } = await import('../src/evidence.ts');
    let checked = 0;
    const bad: string[] = [];
    for (const { dir, c } of loadCases(process.env.TWINS_EVIDENCE ?? EVIDENCE)) {
      const r = await checkBox(dir);
      checked += r.checked;
      bad.push(...r.problems.map((p) => `${c.shop}/${c.case}/${p}`));
    }
    if (bad.length) {
      console.log(`\nBOX FAILED: ${bad.length} problems`);
      for (const p of bad.slice(0, 40)) console.log('  ' + p);
      process.exit(1);
    }
    console.log(`Box: ${checked} filed copies downloaded, every one matches its hash.`);
  }
  console.log(`Verified: every verdict recomputed from raw captures; every file matches its hash. (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
} else if (cmd === 'readme') {
  // Rewrite the results block in README.md from the verified board.
  const { readFileSync, writeFileSync } = await import('node:fs');
  const { board, problems } = buildBoard(process.env.TWINS_EVIDENCE ?? EVIDENCE);
  if (problems.length) {
    console.log('evidence does not verify; README not changed');
    process.exit(1);
  }
  const unsafe = board.rows.filter((r) => r.verdict === 'UNSAFE');
  const lines = [
    '<!-- RESULTS -->',
    `**${board.unsafe} of ${board.shopsReached}** shops a twin could sign up to sent its email to an ad network or identity company, or to an outside company before submit, on two fresh visits, after the twin refused cookies or was offered no choice. Visitor: Netherlands (EU). The lock stopped ${board.locksClean} of ${board.locksTried} of those leaks.`,
    '',
    '| Shop | Who got the email | What the twin clicked |',
    '|---|---|---|',
    ...unsafe.map((r) => `| ${r.shop} | ${r.confirmed.join(', ')} | ${r.consent} |`),
    '',
    `Every row is recomputed by \`npx twins verify\` from \`evidence/\`. ${board.safe} shops were clean; ${board.notRun} could not be tested (bot checks or no sign-up box) and are shown as such on the Leak Board.`,
    '<!-- /RESULTS -->',
  ];
  const md = readFileSync('README.md', 'utf8');
  const out = md.includes('<!-- /RESULTS -->') ? md.replace(/<!-- RESULTS -->[\s\S]*<!-- \/RESULTS -->/, lines.join('\n')) : md.replace('<!-- RESULTS -->', lines.join('\n'));
  writeFileSync('README.md', out);
  console.log(`README results updated: ${board.unsafe} of ${board.shopsReached}`);
} else if (cmd === 'box-file') {
  const { fileCase } = await import('../src/connectors/box.ts');
  const { loadCases } = await import('../src/evidence.ts');
  let n = 0;
  for (const { dir, c } of loadCases(process.env.TWINS_EVIDENCE ?? EVIDENCE)) {
    const r = await fileCase(dir, c.shop, c.case, c.verdict.verdict);
    n++;
    console.log(`${c.shop}/${c.case}: ${Object.keys(r.files).length} files in Box folder ${r.folder}`);
  }
  console.log(`${n} cases filed.`);
} else if (cmd === 'run') {
  const { Agent } = await import('../src/agent/agent.ts');
  const { OllamaModel } = await import('../src/connectors/ollama.ts');
  const { SpriteRoom, LocalRoom } = await import('../src/room/client.ts');
  const shop = rest[0]?.startsWith('http') ? rest[0] : `https://${rest[0]}/`;
  const rooms = process.env.TWINS_ROOMS ?? 'local';
  const room = rooms === 'local' ? new LocalRoom() : new SpriteRoom(rooms.split(',')[0].split(':')[0], rooms.split(',')[0].split(':')[1]);
  const a = new Agent({ model: new OllamaModel(), room, shopUrl: shop, goal: `Is it safe to sign up to ${new URL(shop).hostname}? Protect me there.`, visitor: process.env.TWINS_VISITOR ?? 'NL (EU)', onStep: (s) => console.log(`${s.n}. ${s.tool}: ${s.result}`), onSay: (t) => console.log(`\n>> ${t}\n`) });
  const c = await a.run();
  console.log(JSON.stringify(c.verdict));
  if (room instanceof LocalRoom) await room.stop();
} else {
  console.log('usage: twins verify [--box] | twins board | twins readme | twins box-file | twins run <shop>');
  process.exit(cmd ? 1 : 0);
}
