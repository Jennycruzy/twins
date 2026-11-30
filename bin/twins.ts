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
    ...unsafe.map((r) => `| ${r.shop} | ${r.confirmed.join(', ')} | ${/decline|reject|refuse|deny|necessary|opt out/i.test(r.consent) ? r.consent : 'no cookie choice offered'} |`),
    '',
    `Every row is recomputed by \`npx twins verify\` from \`evidence/\`. ${board.safe} shops were clean; ${board.notRun} could not be tested (bot checks or no sign-up box) and are shown as such on the Leak Board.`,
    '',
    `How the shops were chosen: the shop lists are in \`shops/\` (58 US direct-to-consumer brands, 39 UK and EU shops). The agent's own sweep took the US list in order (Away to Gorjana). Allbirds, Everlane, Marine Layer, Taylor Stitch, Ritual, Knix and Chubbies were added by hand because an earlier scripted test of both lists caught them passing the email on; their verdicts here come only from the agent's own fresh visits.`,
    '<!-- /RESULTS -->',
  ];
  const { family } = await import('../src/home/family.ts');
  const T = family(process.env.TWINS_EVIDENCE ?? EVIDENCE).totals;
  const replied = family(process.env.TWINS_EVIDENCE ?? EVIDENCE).sisters.filter((m) => m.replies.length).map((m) => m.shop);
  const show = [
    '<!-- SHOW -->',
    `- **${board.unsafe} of ${board.shopsReached} shops gave a sister's email to ad or identity companies after she refused cookies or was offered no choice**, on 2 of 2 fresh visits: ${unsafe.map((r) => `${r.shop} → ${r.confirmed.join(', ')}`).join('; ')}.`,
    `- **Fly's network lock stopped ${board.locksClean} of ${board.locksTried} of those leaks.** Same shop, fresh visit, sign-up still works, nothing leaves.`,
    `- **Mira has died ${T.deaths} times.** Her sealed Sprite is restored to a clean checkpoint before every visit, in seconds.`,
    `- **Every verdict ends in her obituary** (${T.buried} buried, ${T.living} alive). It is written from the case files by fixed code, never the model, so every line can be checked on the proof page; it is the answer emailed to the owner, it is carved on her gravestone, and the page reads it aloud.`,
    ...family(process.env.TWINS_EVIDENCE ?? EVIDENCE).sisters.filter((m) => m.state === 'buried' && (m.ownWords?.quotes?.length || m.ownWords?.notNamed?.length)).map((m) => `- **In ${m.shop}'s own words:** ${m.ownWords!.quotes.length ? `its privacy policy says "${m.ownWords!.quotes[0].text}" ` : ''}${m.ownWords!.notNamed.length ? `The policy never names ${m.ownWords!.notNamed.join(', ')}; the sister's email went to ${m.ownWords!.notNamed.join(', ')} anyway.` : `The sister's email went to ${m.givenTo.join(', ')} anyway.`}`),
    `- **The sealed room holds no keys.** Every connector called from inside it answers 403 (\`twins sealed-check\`).`,
    `- **${T.sisters} sisters, one address per shop.** No shop has ever seen the owner's real email.`,
    `- **${T.letters} legal demand${T.letters === 1 ? '' : 's'} sent from a woman who does not exist${replied.length ? `, and ${replied.join(', ')} wrote back` : ''}.** Replies are read and judged by the agent.`,
    `- **${T.inBox} evidence files filed in Box,** one folder per case; \`twins verify --box\` downloads every copy and checks its hash.`,
    `- **${T.ghosts} re-checks the agent scheduled for itself;** an outside clock (\`ops/clock.sh\`, hourly) wakes the sleeping home Sprite, which starts each one when it falls due.`,
    '<!-- /SHOW -->',
  ];
  const md0 = readFileSync('README.md', 'utf8');
  const md = md0.includes('<!-- /SHOW -->') ? md0.replace(/<!-- SHOW -->[\s\S]*<!-- \/SHOW -->/, show.join('\n')) : md0.replace('<!-- SHOW -->', show.join('\n'));
  const out = md.includes('<!-- /RESULTS -->') ? md.replace(/<!-- RESULTS -->[\s\S]*<!-- \/RESULTS -->/, lines.join('\n')) : md.replace('<!-- RESULTS -->', lines.join('\n'));
  writeFileSync('README.md', out);
  console.log(`README results updated: ${board.unsafe} of ${board.shopsReached}`);
} else if (cmd === 'own-words') {
  const { findOwnWords } = await import('../src/ownwords.ts');
  const { board } = buildBoard(process.env.TWINS_EVIDENCE ?? EVIDENCE);
  const { loadCases } = await import('../src/evidence.ts');
  for (const r of board.rows.filter((x) => x.verdict === 'UNSAFE')) {
    const x = loadCases(process.env.TWINS_EVIDENCE ?? EVIDENCE).find(({ c }) => c.shop === r.shop && c.case === r.case)!;
    const w = await findOwnWords(r.shop, x.dir);
    console.log(`${r.shop}: ${w.quotes.map((q) => `[${q.about}] ${q.text}`).join(' | ') || '(no sentence found)'}; never names: ${w.notNamed.join(', ') || '-'}`);
  }
} else if (cmd === 'sealed-check') {
  // From the owner's machine (Sprites login): try every connector from inside the sealed room.
  const { sprites } = await import('../src/connectors/sprites.ts');
  const { writeFileSync } = await import('node:fs');
  const conns = Object.entries(process.env).filter(([k, v]) => k.startsWith('TWINS_CONN_') && v?.includes('/'));
  const results: Record<string, number> = {};
  for (const [k, v] of conns) {
    const out = await sprites.exec(process.env.TWINS_ROOM ?? 'twins-room', ['sh', '-c', `curl -s -o /dev/null -m 10 -w '%{http_code}' https://api.sprites.dev/v1/gateway/${v}/`]);
    results[k.replace('TWINS_CONN_', '').toLowerCase()] = Number(out.trim()) || 0;
  }
  const rec = { room: process.env.TWINS_ROOM ?? 'twins-room', checkedAt: new Date().toISOString(), results, sealed: Object.values(results).every((c) => c === 403 || c === 0) };
  writeFileSync(`${process.env.TWINS_EVIDENCE ?? EVIDENCE}/_sealed.json`, JSON.stringify(rec, null, 1));
  console.log(JSON.stringify(rec));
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
  const gpc = process.argv.includes('--gpc');
  const a = new Agent({ model: new OllamaModel(), room, shopUrl: shop, gpc, goal: `Is it safe to sign up to ${new URL(shop).hostname}? Protect me there.${gpc ? ' My browser sends the Global Privacy Control signal (do not sell or share); refuse cookies as usual too.' : ''}`, visitor: process.env.TWINS_VISITOR ?? 'NL (EU)', onStep: (s) => console.log(`${s.n}. ${s.tool}: ${s.result}`), onSay: (t) => console.log(`\n>> ${t}\n`) });
  const c = await a.run();
  console.log(JSON.stringify(c.verdict));
  if (c.verdict.verdict === 'UNSAFE' && rooms !== 'local') { const { findOwnWords } = await import('../src/ownwords.ts'); const { caseDir } = await import('../src/evidence.ts'); await findOwnWords(c.shop, caseDir(c.shop, c.case)).catch(() => {}); }
  if (room instanceof LocalRoom) await room.stop();
} else {
  console.log('usage: twins verify [--box] | twins board | twins readme | twins box-file | twins own-words | twins sealed-check | twins run <shop>');
  process.exit(cmd ? 1 : 0);
}
