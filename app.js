(function () {
  const F = window.FIXTURES;
  const $ = (id) => document.getElementById(id);

  // Measured against the live JPL APIs on 6 Dec 2026: an exact lookup takes about 0.5 s,
  // a "names containing…" search 7–12 s.
  const SPEEDS = {
    real: { lookup: 600, search: 9000 },
    fast: { lookup: 200, search: 1200 }
  };

  const SUGGESTIONS = [
    { q: '2026 QQ8', note: 'exact' },
    { q: 'QQ8', note: '180 matches' },
    { q: 'RH120' },
    { q: 'Bennu' },
    { q: 'Halley' },
    { q: "'Oumuamua" },
    { q: 'xyz123', note: 'no match' }
  ];

  const CLASSES = {
    ATE: ['Aten', "crosses Earth's orbit, mostly inside it"],
    APO: ['Apollo', "crosses Earth's orbit"],
    AMO: ['Amor', "comes close to Earth's orbit from outside"],
    IEO: ['Atira', "stays inside Earth's orbit"],
    MCA: ['Mars-crosser', "crosses Mars's orbit"],
    IMB: ['Inner main belt', 'between Mars and Jupiter'],
    MBA: ['Main belt', 'between Mars and Jupiter'],
    OMB: ['Outer main belt', 'between Mars and Jupiter'],
    TJN: ['Jupiter trojan', 'shares Jupiter’s orbit'],
    CEN: ['Centaur', 'between Jupiter and Neptune'],
    TNO: ['Trans-Neptunian', 'beyond Neptune'],
    AST: ['Asteroid', ''],
    HTC: ['Halley-type comet', 'returns every 20 to 200 years'],
    JFc: ['Jupiter-family comet', 'returns in under 20 years'],
    ETc: ['Encke-type comet', 'stays inside Jupiter’s orbit'],
    CTc: ['Chiron-type comet', ''],
    COM: ['Comet', ''],
    PAR: ['Parabolic comet', 'passing through'],
    HYP: ['Hyperbolic comet', 'passing through'],
    HYA: ['Interstellar object', 'passing through the Solar System']
  };

  const CENTERS = ['Sun', 'Earth', 'Moon', 'Mars', 'Jupiter'];

  const state = {
    phase: 'idle', // idle | lookup | searching | results | detail | notfound | unknown
    query: '',
    results: [],
    shown: 25,
    detail: null,
    fromResults: false,
    lastResultId: null,
    center: 'Sun',
    added: [],
    focus: 'Earth',
    speed: 'real',
    token: 0,
    started: 0
  };

  // ---------- Helpers ----------

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const norm = (q) => q.trim().replace(/\s+/g, ' ').toLowerCase();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const isAdded = (o) => state.added.some((x) => x.obj.id === o.id);
  const canAdd = (o) => o.per !== null && o.e < 1;

  function classLabel(o) {
    const c = CLASSES[o.cls];
    return c ? c[0] : o.cls;
  }

  function typeLine(o) {
    const c = CLASSES[o.cls];
    if (!c) return o.kind === 'comet' ? 'Comet' : 'Asteroid';
    if (o.kind === 'comet' || o.cls === 'HYA') return c[1] ? `${c[0]}, ${c[1]}` : c[0];
    return c[1] ? `${c[0]} asteroid, ${c[1]}` : `${c[0]} asteroid`;
  }

  function fmtLength(km) {
    if (km >= 1) return `${km >= 10 ? Math.round(km) : km.toFixed(1)} km`;
    const m = km * 1000;
    return `${m >= 10 ? Math.round(m) : m.toFixed(1)} m`;
  }

  // Size from brightness: D = 1329 km / sqrt(albedo) * 10^(-H/5), for albedos 0.25 down to 0.05.
  function sizeFromH(H) {
    const d = (p) => (1329 / Math.sqrt(p)) * Math.pow(10, -H / 5);
    return [d(0.25), d(0.05)];
  }

  function sizeShort(o) {
    if (o.D) return fmtLength(o.D);
    if (o.H !== null) {
      const [lo, hi] = sizeFromH(o.H);
      return `~${fmtLength(Math.sqrt(lo * hi))}`;
    }
    return '';
  }

  function sizeLong(o) {
    if (o.D) return { text: `${fmtLength(o.D)} across` };
    if (o.H !== null) {
      const [lo, hi] = sizeFromH(o.H);
      return { text: `About ${fmtLength(lo).replace(/ (m|km)$/, '')}–${fmtLength(hi)}`, note: 'Estimated from how bright it is' };
    }
    return { text: 'Unknown', note: o.kind === 'comet' ? 'Comets are hidden in their own dust and gas' : '' };
  }

  function orbitLine(o) {
    if (!canAdd(o)) return { text: 'Passing through', note: "Doesn't go around the Sun" };
    const days = o.per;
    if (days < 730) return { text: `Around the Sun every ${Math.round(days)} days` };
    return { text: `Around the Sun every ${(days / 365.25).toFixed(1)} years` };
  }

  function rank(o, term) {
    const word = new RegExp(`(^|[^a-z0-9])${term.replace(/[^a-z0-9]/g, '')}($|[^a-z0-9])`, 'i');
    const exact = word.test(o.fullName) ? 0 : 2;
    return exact + (o.neo ? 0 : 1);
  }

  function findSearch(q) {
    const compact = q.replace(/[^a-z0-9]/g, '');
    if (F.searches[compact]) return compact;
    return Object.keys(F.searches).find((k) => compact.endsWith(k)) || null;
  }

  // ---------- Search flow ----------

  async function runSearch(raw) {
    const q = norm(raw);
    if (!q) return;
    const token = ++state.token;
    const speed = SPEEDS[state.speed];
    state.query = raw.trim().replace(/\s+/g, ' ');
    state.detail = null;
    state.center = 'Sun';

    // Step 1: an exact lookup, which is fast.
    state.phase = 'lookup';
    render();
    await wait(speed.lookup);
    if (token !== state.token) return;

    const id = F.aliases[q];
    if (id) {
      openDetail(F.lookups[id], false);
      announce(`Found ${F.lookups[id].display}.`);
      return;
    }

    // Step 2: no single match, so search all names containing the text, which is slow.
    const key = findSearch(q);
    if (!key && q !== 'xyz123') {
      state.phase = 'unknown';
      render();
      return;
    }
    state.phase = 'searching';
    state.started = Date.now();
    render();
    tick(token);
    await wait(speed.search);
    if (token !== state.token) return;

    const rows = key ? F.searches[key].slice() : [];
    if (!rows.length) {
      state.phase = 'notfound';
      render(); // the message itself is a live region
      return;
    }
    rows.sort((a, b) => rank(a, key) - rank(b, key) || (a.H ?? 99) - (b.H ?? 99));
    state.results = rows;
    state.shown = 25;
    state.phase = 'results';
    render();
    announce(`${rows.length} ${rows.length === 1 ? 'object' : 'objects'} found.`);
  }

  function tick(token) {
    if (token !== state.token || state.phase !== 'searching') return;
    const el = document.querySelector('[data-elapsed]');
    if (el) el.textContent = `${Math.floor((Date.now() - state.started) / 1000)} s`;
    setTimeout(() => tick(token), 250);
  }

  function cancelSearch() {
    state.token++;
    state.phase = 'idle';
    render();
    $('search').focus();
  }

  function openDetail(o, fromResults) {
    state.token++; // a search still running mustn't replace the card the user opened
    state.detail = o;
    state.fromResults = fromResults;
    state.center = (state.added.find((x) => x.obj.id === o.id) || {}).center || 'Sun';
    state.phase = 'detail';
    render();
    const h = document.querySelector('.card-title');
    if (h) h.focus();
  }

  function backToResults() {
    state.phase = 'results';
    render();
    const btn = document.querySelector(`[data-result="${CSS.escape(state.lastResultId || '')}"]`);
    if (btn) btn.focus();
  }

  // ---------- Adding, focusing, removing ----------

  function add(o) {
    if (isAdded(o) || !canAdd(o)) return;
    state.added.push({ obj: o, center: state.center, visible: true });
    render();
    toast(`Added ${o.display}.`, 'Fly to', () => flyTo(o.display));
  }

  function flyTo(name) {
    const x = state.added.find((a) => a.obj.display === name);
    if (!x) return; // removed since, e.g. from an older notification
    state.focus = name;
    x.visible = true;
    render();
  }

  function remove(o) {
    const i = state.added.findIndex((x) => x.obj.id === o.id);
    if (i < 0) return;
    const [item] = state.added.splice(i, 1);
    const wasFocused = state.focus === o.display;
    if (wasFocused) state.focus = 'Sun';
    render();
    toast(
      wasFocused ? `Removed ${o.display}. The view moved to the Sun.` : `Removed ${o.display}.`,
      'Undo',
      () => {
        if (isAdded(o)) return;
        state.added.splice(i, 0, item);
        if (wasFocused) state.focus = o.display;
        render();
      }
    );
  }

  // ---------- Rendering ----------

  function render() {
    renderResults();
    renderAdded();
    $('focus-name').textContent = state.focus;
    $('clear').hidden = !$('search').value;
    window.Sketch.draw($('sketch'), state);
  }

  function chipsHtml() {
    return `<div class="chips">${SUGGESTIONS.map((s) =>
      `<button type="button" class="chip" data-try="${esc(s.q)}">${esc(s.q)}${s.note ? ` <small>${esc(s.note)}</small>` : ''}</button>`
    ).join('')}</div>`;
  }

  function renderResults() {
    const el = $('results');
    const q = esc(state.query);
    switch (state.phase) {
      case 'idle':
        el.innerHTML = state.added.length ? '' : `
          <div class="state">
            <p>Add asteroids and comets to the scene, with their orbits.</p>
            <p class="help">Try one of these. The prototype has saved answers for them:</p>
            ${chipsHtml()}
          </div>`;
        break;
      case 'lookup':
        el.innerHTML = `
          <div class="state loading" role="status">
            <span class="spinner" aria-hidden="true"></span>
            <div><p class="state-title">Looking up “${q}”…</p></div>
          </div>`;
        break;
      case 'searching':
        el.innerHTML = `
          <div class="state" role="status">
            <div class="loading">
              <span class="spinner" aria-hidden="true"></span>
              <div>
                <p class="state-title">No single object is called “${q}”. Searching all names that contain it…</p>
                <p class="help">Searching over a million objects can take 10 to 15 seconds. <span data-elapsed>0 s</span></p>
              </div>
            </div>
            <div class="progress" aria-hidden="true"><span></span></div>
            <p style="margin-top:10px"><button type="button" class="text-button" data-action="cancel">Cancel</button></p>
          </div>`;
        break;
      case 'notfound':
        el.innerHTML = `
          <div class="state" role="status">
            <p class="state-title">No object matches “${q}”.</p>
            <p class="help">Check the spelling, or search by designation, like 2006 RH120.</p>
          </div>`;
        break;
      case 'unknown':
        el.innerHTML = `
          <div class="state" role="status">
            <p class="state-title">The prototype doesn't know “${q}”.</p>
            <p class="help">It can't reach JPL from a web page, so it replays a few real searches saved on 6 Dec 2026. Try one of these:</p>
            ${chipsHtml()}
          </div>`;
        break;
      case 'results':
        el.innerHTML = resultsHtml();
        break;
      case 'detail':
        el.innerHTML = detailHtml(state.detail);
        break;
    }
  }

  function resultsHtml() {
    const rows = state.results.slice(0, state.shown);
    const left = state.results.length - rows.length;
    const n = state.results.length;
    return `
      <div class="results-head">
        <p class="results-count">${n} ${n === 1 ? 'object contains' : 'objects contain'} “${esc(state.query)}”</p>
        <span class="results-order">Near Earth first</span>
      </div>
      <ul class="result-list">
        ${rows.map((o) => `
          <li>
            <button type="button" class="result" data-result="${esc(o.id)}">
              <span class="result-name">${esc(o.display)}
                ${o.neo ? '<span class="badge badge-near">Near Earth</span>' : ''}
                ${o.kind === 'comet' ? '<span class="badge badge-comet">Comet</span>' : ''}
                ${isAdded(o) ? '<span class="badge badge-added">Added</span>' : ''}
              </span>
              <span class="result-meta">${esc([o.fullName !== o.display && o.fullName !== `(${o.display})` ? o.fullName : '', classLabel(o), sizeShort(o)].filter(Boolean).join(' · '))}</span>
            </button>
          </li>`).join('')}
      </ul>
      ${left > 0 ? `<button type="button" class="button more" data-action="more">Show ${Math.min(25, left)} more (${left} not shown)</button>` : ''}`;
  }

  function detailHtml(o) {
    const size = sizeLong(o);
    const orbit = orbitLine(o);
    const added = isAdded(o);
    const sub = o.fullName !== o.display && o.fullName !== `(${o.display})` ? o.fullName : '';
    const jpl = `https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(o.id)}`;
    let actions;
    if (!canAdd(o)) {
      actions = `
        <p class="blocked">Can't be added yet: ${esc(o.display)} is passing through the Solar System and never comes back, so there's no orbit around the Sun to draw.</p>
        <button type="button" class="button block" disabled>Add to scene</button>`;
    } else if (added) {
      actions = `
        <p class="added-state">✓ Added to the scene</p>
        <div class="actions">
          <button type="button" class="button primary" data-action="fly">Fly to</button>
          <button type="button" class="button" data-action="remove">Remove</button>
        </div>`;
    } else {
      actions = `
        <div class="field">
          <label for="center">Draw the orbit around</label>
          <select id="center">
            ${CENTERS.map((c) => `<option ${c === state.center ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
          <p class="help">Most asteroids and comets go around the Sun.</p>
        </div>
        <button type="button" class="button primary block" data-action="add">Add to scene</button>`;
    }
    return `
      ${state.fromResults ? `<button type="button" class="text-button back" data-action="back">← ${state.results.length} results for “${esc(state.query)}”</button>` : ''}
      <article class="card">
        <h3 class="card-title" tabindex="-1">${esc(o.display)}</h3>
        ${sub ? `<p class="card-sub">${esc(sub)}</p>` : ''}
        <div class="card-tags">
          <span class="badge ${o.kind === 'comet' ? 'badge-comet' : 'badge-near'}" style="${o.kind === 'comet' ? '' : 'background:var(--dark-5);color:var(--dark-0)'}">${o.kind === 'comet' ? 'Comet' : o.cls === 'HYA' ? 'Interstellar' : 'Asteroid'}</span>
          ${o.neo ? '<span class="badge badge-near">Near Earth</span>' : ''}
        </div>
        <dl class="facts">
          <dt>Type</dt><dd>${esc(typeLine(o))}</dd>
          <dt>Size</dt><dd>${esc(size.text)}${size.note ? `<span class="note">${esc(size.note)}</span>` : ''}</dd>
          <dt>Orbit</dt><dd>${esc(orbit.text)}${orbit.note ? `<span class="note">${esc(orbit.note)}</span>` : ''}</dd>
          <dt>3D model</dt><dd><span class="note" style="font-size:13px">None yet</span></dd>
        </dl>
        ${actions}
        <a class="jpl-link" href="${jpl}" target="_blank" rel="noopener">More in the JPL database<span class="visually-hidden"> (opens in a new tab)</span> ↗</a>
      </article>`;
  }

  function renderAdded() {
    const el = $('added-list');
    $('added-title').textContent = state.added.length ? `Added objects (${state.added.length})` : 'Added objects';
    if (!state.added.length) {
      el.innerHTML = '<p class="added-empty">Nothing added yet. Objects you add appear here and in the Scene panel.</p>';
      return;
    }
    el.innerHTML = state.added.map((x, i) => {
      const o = x.obj;
      const focused = state.focus === o.display;
      return `
        <div class="added-row">
          <button type="button" class="icon-button small danger" data-remove="${i}" aria-label="Remove ${esc(o.display)}">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>
          </button>
          <button type="button" class="added-name" data-open="${i}">
            <strong>${esc(o.display)}</strong>
            <span>${esc(classLabel(o))}${x.center !== 'Sun' ? ` · around ${esc(x.center)}` : ''}${focused ? ' · in focus' : ''}</span>
          </button>
          <button type="button" class="icon-button small ${focused ? 'is-focused' : ''}" data-fly="${i}" aria-label="Fly to ${esc(o.display)}" title="Fly to">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4" stroke="currentColor" stroke-width="2"/></svg>
          </button>
          <input type="checkbox" class="check" data-visible="${i}" ${x.visible ? 'checked' : ''} aria-label="Show ${esc(o.display)}" title="Show or hide">
        </div>`;
    }).join('');
  }

  // ---------- Toasts and announcements ----------

  function toast(text, actionLabel, action) {
    const box = $('toasts');
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = `<p>${esc(text)}</p>${actionLabel ? `<button type="button" class="text-button">${esc(actionLabel)}</button>` : ''}`;
    const close = () => t.remove();
    if (actionLabel) t.querySelector('button').addEventListener('click', () => { action(); close(); });
    box.appendChild(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(close, 7000);
  }

  function announce(text) {
    // The results area is a live region in each state; this adds a short summary for screen readers.
    let live = $('announcer');
    if (!live) {
      live = document.createElement('p');
      live.id = 'announcer';
      live.className = 'visually-hidden';
      live.setAttribute('aria-live', 'polite');
      document.body.appendChild(live);
    }
    live.textContent = '';
    setTimeout(() => { live.textContent = text; }, 50);
  }

  // ---------- Events ----------

  $('search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch($('search').value);
  });

  $('search').addEventListener('input', () => { $('clear').hidden = !$('search').value; });

  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      $('search').value = '';
      cancelSearch();
    }
  });

  $('clear').addEventListener('click', () => {
    $('search').value = '';
    cancelSearch();
  });

  document.querySelector('.panel').addEventListener('click', (e) => {
    const t = e.target.closest('button, input');
    if (!t) return;
    const d = t.dataset;
    if (d.try) {
      $('search').value = d.try;
      runSearch(d.try);
    } else if (d.result) {
      state.lastResultId = d.result;
      openDetail(state.results.find((o) => o.id === d.result), true);
    } else if (d.action === 'more') {
      state.shown += 25;
      render();
    } else if (d.action === 'cancel') {
      cancelSearch();
    } else if (d.action === 'back') {
      backToResults();
    } else if (d.action === 'add') {
      add(state.detail);
    } else if (d.action === 'fly') {
      flyTo(state.detail.display);
    } else if (d.action === 'remove') {
      remove(state.detail);
    } else if (d.remove !== undefined) {
      remove(state.added[+d.remove].obj);
    } else if (d.open !== undefined) {
      const o = state.added[+d.open].obj;
      openDetail(o, false);
    } else if (d.fly !== undefined) {
      flyTo(state.added[+d.fly].obj.display);
    } else if (d.visible !== undefined) {
      state.added[+d.visible].visible = t.checked;
      render();
    }
  });

  document.querySelector('.panel').addEventListener('change', (e) => {
    if (e.target.id === 'center') state.center = e.target.value;
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.phase === 'detail' && state.fromResults && document.activeElement !== $('search')) {
      backToResults();
    }
  });

  $('speed').addEventListener('change', (e) => { state.speed = e.target.value; });

  $('reset').addEventListener('click', () => {
    Object.assign(state, { phase: 'idle', query: '', results: [], detail: null, added: [], focus: 'Earth', token: state.token + 1 });
    $('search').value = '';
    $('toasts').innerHTML = '';
    render();
    $('search').focus();
  });

  window.addEventListener('resize', () => window.Sketch.draw($('sketch'), state));

  render();
})();
