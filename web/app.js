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

  return { esc, watch, stats, verdictHtml, stepHtml, funeral, NICE };
})();
