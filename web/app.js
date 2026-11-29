// Shared page code: live run view, verdict card, stats and board.
const TW = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const NICE = {
    twin_create: 'Made a twin',
    room_restore: 'Reset the sealed room',
    room_open: 'Opened the shop',
    room_look: 'Looked at the page',
    room_click: 'Clicked',
    room_type_email: "Typed the twin's email",
    room_key: 'Pressed a key',
    room_scroll: 'Scrolled',
    room_wait: 'Waited',
    run_finish: 'Saved the visit',
    jev_check: 'Asked Jev',
    verdict: 'Checked the evidence',
    lock: 'Locked the door',
    research: 'Read the privacy policy',
    policy_lookup: 'Searched the policy',
    letter_send: 'Wrote to the shop',
    tell_owner: 'Told you',
    schedule: 'Set a reminder',
    done: 'Finished',
  };

  function stepHtml(s) {
    return `<div class="step"><span class="t">${(s.ms / 1000).toFixed(1)} s</span><div class="what">${esc(NICE[s.tool] ?? s.tool)}: ${esc(s.result)}</div>${s.reason ? `<div class="why">${esc(s.reason)}</div>` : ''}</div>`;
  }

  function verdictHtml(v, shop, caseId) {
    const cls = v.verdict.verdict.toLowerCase();
    const title = { UNSAFE: `Unsafe: ${shop} passes your email on`, SAFE: `Safe for now at ${shop}`, MAYBE: `Not sure yet about ${shop}`, NOT_RUN: `Could not test ${shop}` }[v.verdict.verdict];
    const who = v.verdict.confirmed.length ? `<p>Got the twin's email on every fresh visit: <span class="who">${esc(v.verdict.confirmed.join(', '))}</span>.</p>` : '';
    const lock = v.lock ? `<p>Lock: ${v.lock.result === 'CLEAN' ? `after blocking ${v.lock.hosts.length} tracker addresses, the same sign-up sent the email to nobody outside, and the sign-up still worked.` : v.lock.result === 'STILL_LEAKS' ? 'blocking those hosts was not enough; the email still left.' : 'not tried yet.'}</p>` : '';
    const twin = v.verdict.verdict === 'UNSAFE' && v.twin?.email ? `<div class="twin">Use this address there instead: <code>${esc(v.twin.email)}</code></div>` : '';
    return `<div class="verdict ${cls}"><h3>${esc(title)}</h3><p>${esc(v.verdict.reason)}.</p>${who}${lock}${twin}<p><a href="/case/${esc(v.shop)}/${esc(caseId)}">See the proof</a></p></div>`;
  }

  function watch(id, onEnd) {
    const run = document.getElementById('run');
    const steps = document.getElementById('steps');
    const screen = document.getElementById('screen');
    run.hidden = false;
    steps.innerHTML = '';
    document.getElementById('verdict').innerHTML = '';
    let caseId = '';
    let shop = '';
    let roomName = '';
    const es = new EventSource('/api/live/' + id);
    const show = (s) => {
      steps.insertAdjacentHTML('afterbegin', stepHtml(s));
      if (s.screenshot && caseId) {
        const [runDir, , name] = s.screenshot.split('/');
        const src = `/live-shot/${caseId}-${runDir}/${name}?room=${encodeURIComponent(roomName)}`;
        screen.innerHTML = `<img alt="What the twin sees" src="${src}" onerror="this.src='/evidence/${esc(shop)}/${esc(caseId)}/${esc(s.screenshot)}'">`;
      }
    };
    es.addEventListener('hello', (e) => {
      const d = JSON.parse(e.data);
      shop = d.shop.replace(/^www\./, '');
      caseId = d.case || '';
      document.getElementById('runtitle').textContent = `A twin is visiting ${shop}`;
      (d.steps || []).forEach(show);
    });
    es.addEventListener('case', (e) => { const d = JSON.parse(e.data); caseId = d.case; shop = d.shop; });
    es.addEventListener('room', (e) => { const d = JSON.parse(e.data); roomName = d.room; document.getElementById('roomline').textContent = d.kind === 'sprite' ? `Sealed room: Fly Sprite ${d.room}, reset to a clean checkpoint before every visit.` : `Room: ${d.room} (local)`; });
    es.addEventListener('queued', (e) => { document.getElementById('runtitle').textContent = `Waiting for a free room (${JSON.parse(e.data).position} ahead)`; });
    es.addEventListener('step', (e) => show(JSON.parse(e.data)));
    es.addEventListener('verdict', (e) => { const v = JSON.parse(e.data); document.getElementById('verdict').innerHTML = verdictHtml(v, shop, v.case); funeral(v.shop, v.case); });
    es.addEventListener('error', (e) => { if (e.data) document.getElementById('verdict').innerHTML = `<div class="verdict not_run"><h3>Something went wrong</h3><p>${esc(JSON.parse(e.data).error)}</p></div>`; });
    es.addEventListener('end', () => { es.close(); onEnd && onEnd(); document.getElementById('runtitle').textContent = `Finished at ${shop}`; });
  }

  // The sister's obituary (or good news), written from the evidence by the server, read aloud on request.
  async function funeral(shop, caseId, el = document.getElementById('verdict')) {
    const r = await fetch(`/api/obituary/${encodeURIComponent(shop)}/${encodeURIComponent(caseId)}`);
    if (!r.ok) return;
    const { text } = await r.json();
    if (!text) return;
    const dead = text.startsWith('OBITUARY');
    const box = document.createElement('div');
    box.className = dead ? 'obit stone-big' : 'obit alive-big';
    const body = text.replace(/^OBITUARY\n\n/, '');
    const who = (body.match(/^(?:Good news\. )?(.+? #\d+)/) || [])[1] || '';
    const linked = esc(body).replace(/https?:\/\/\S+/g, (u) => `<a href="${u}">${u}</a>`);
    box.innerHTML = `<div class="rip">${dead ? 'Here lies' : 'Alive'}</div><div class="who-n">${esc(who)}</div><pre>${linked}</pre>${'speechSynthesis' in window ? `<button class="primary hear">${dead ? 'Hear her eulogy' : 'Hear the good news'}</button>` : ''}`;
    el.appendChild(box);
    box.querySelector('.hear')?.addEventListener('click', () => {
      speechSynthesis.cancel();
      const say = text.replace(/^OBITUARY\n\n/, '').split('\nUse her address')[0].replace(/https?:\S+/g, '');
      const u = new SpeechSynthesisUtterance(say);
      u.rate = dead ? 0.88 : 1;
      u.pitch = dead ? 0.8 : 1.1;
      speechSynthesis.speak(u);
    });
  }

  async function stats(el) {
    const r = await fetch('/api/board');
    const { board } = await r.json();
    if (!board.shopsTested) return;
    el.innerHTML = `<div class="stat"><b>${board.unsafe} of ${board.shopsReached}</b><span>shops passed the twin's email on</span></div><div class="stat"><b>${board.shopsTested}</b><span>shops tested</span></div><div class="stat"><b>${board.locksClean} of ${board.locksTried}</b><span>leaks stopped by the lock</span></div>`;
  }

  // A finished visit, replayed in about a minute from its own evidence: the steps the agent took, the
  // screenshots the room saved, and each recorded request placed at the moment it really left.
  async function replay(el, shop, caseId) {
    const c = await fetch(`/api/case/${encodeURIComponent(shop)}/${encodeURIComponent(caseId)}`).then((r) => r.json());
    const base = `/evidence/${encodeURIComponent(shop)}/${encodeURIComponent(caseId)}`;
    const opens = c.steps.filter((s) => s.tool === 'room_open');
    const runNames = [...c.runs ? Object.keys(c.runs) : []].sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]));
    // Each run's capture times count from when its page was opened.
    const events = c.steps.map((s) => ({ at: Date.parse(s.t), step: s }));
    const confirmed = new Set(c.verdict?.confirmed || []);
    runNames.forEach((name, i) => {
      const locked = (c.lockRuns || []).includes(name);
      const o = opens[i];
      const run = c.runs[name];
      if (!o || !run) return;
      const start = Date.parse(o.t) - (o.ms || 0);
      const who = (h) => (run.recipients || []).find((r) => r.hosts.includes(h));
      const seen = new Set();
      const failed = new Set(run.capture.filter((x) => x.failedSeq !== undefined).map((x) => x.failedSeq));
      for (const x of run.capture) {
        if (x.failedSeq !== undefined) continue;
        const r = who(x.host);
        // Fresh visits show the leaks; the locked visit shows each confirmed company the lock stopped.
        const stopped = locked && failed.has(x.seq) && confirmed.has(r?.company);
        if (!r || !(stopped || (!locked && r.leak))) continue;
        const key = r.company;
        if (seen.has(key)) continue;
        seen.add(key);
        events.push({ at: start + x.t, net: { company: r.company, host: x.host, before: x.phase === 'typing', blocked: stopped, visit: i + 1 } });
      }
      // A clean locked visit: say so plainly, when that visit was saved.
      if (locked && !seen.size && c.lock?.result === 'CLEAN') {
        const fin = c.steps.filter((s) => s.tool === 'run_finish')[i];
        events.push({ at: fin ? Date.parse(fin.t) - 1 : start + 1, net: { company: 'Nobody', clean: true, visit: i + 1 } });
      }
    });
    events.sort((a, b) => a.at - b.at);
    const SAY = {
      twin_create: () => 'A sister is born, with an address of her own for this shop.',
      room_restore: (s) => `Wiped back to a clean computer${(s.result.match(/in ([\d.]+ s)/) || [])[1] ? ' in ' + s.result.match(/in ([\d.]+ s)/)[1] : ''}.`,
      room_open: (s) => /lock on/.test(s.result) ? 'She goes back with the exits locked.' : 'She opens the shop in a sealed room in Amsterdam.',
      room_click: (s) => `She clicks ${(s.result.match(/"[^"]+"/) || ['a button'])[0]}.`,
      room_type_email: () => 'She types her own address. Not yours.',
      room_key: (s) => `She presses ${(s.result.match(/pressed (\w+)/) || [])[1] || 'a key'}.`,
      run_finish: (s) => s.result.replace(/^visit saved: /, 'Visit saved: '),
      verdict: (s) => s.result,
      lock: (s) => `Fly locks ${(s.result.match(/deny (\d+)/) || [])[1] || 'the'} exits, from outside her computer.`,
      letter_send: (s) => s.result.replace(/^sent/, 'Her eulogy: she sent'),
      schedule: () => 'Her ghost will come back to check.',
    };
    el.innerHTML = `<div class="replay"><div class="rp-screen"><img alt="what the sister saw"><div class="rp-say"></div></div>
      <div class="rp-side"><div class="rp-visit"></div><div class="rp-net"><b>Who got her email</b><ul></ul></div></div>
      <div class="rp-bar"><i></i></div></div>`;
    const img = el.querySelector('img'), say = el.querySelector('.rp-say'), visit = el.querySelector('.rp-visit'), ul = el.querySelector('.rp-net ul'), bar = el.querySelector('.rp-bar i');
    let shot = c.steps.find((s) => s.screenshot);
    if (shot) img.src = `${base}/${shot.screenshot}`;
    let v = 0;
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      bar.style.width = `${Math.round(((i + 1) / events.length) * 100)}%`;
      if (e.net) {
        const li = document.createElement('li');
        li.className = e.net.blocked || e.net.clean ? 'stopped' : 'leak';
        li.innerHTML = e.net.clean
          ? `<span>Nobody</span><small>the sign-up worked and her email never left the room · visit ${e.net.visit}</small>`
          : `<span>${esc(e.net.company)}</span><small>${e.net.blocked ? 'stopped by the lock' : e.net.before ? 'before she pressed submit' : 'after she said no'} · visit ${e.net.visit}</small>`;
        ul.appendChild(li);
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      const s = e.step;
      if (s.tool === 'room_open') { v++; visit.textContent = /lock on/.test(s.result) ? `Visit ${v} · exits locked` : `Visit ${v} · fresh, clean room`; if (/lock on/.test(s.result)) ul.innerHTML = ''; }
      if (s.screenshot) img.src = `${base}/${s.screenshot}`;
      const f = SAY[s.tool];
      if (!f && ['room_look', 'room_wait', 'research', 'policy_lookup', 'tell_owner', 'done'].includes(s.tool)) continue;
      say.textContent = f ? f(s) : String(s.result).slice(0, 160);
      await new Promise((r) => setTimeout(r, s.tool === 'room_key' ? 500 : 1300));
    }
    say.textContent = c.lock?.result === 'CLEAN' ? 'With the exits locked, the sign-up still worked and nothing got out.' : say.textContent;
    await new Promise((r) => setTimeout(r, 1500));
    const g = document.createElement('div');
    el.appendChild(g);
    await funeral(shop, caseId, g);
    g.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  return { esc, watch, stats, verdictHtml, stepHtml, funeral, replay, NICE };
})();
