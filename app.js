(function () {
  const F = window.FIXTURES;
  const $ = (id) => document.getElementById(id);

  // Measured against the live JPL APIs on 6 Dec 2026: an exact lookup takes about 0.5 s;
  // a name search takes about 1 s within a group, and about 12 s across everything.
  const LOOKUP_MS = { real: 600, fast: 200 };
  const searchMs = (group) => (state.speed === 'real' ? group.seconds * 1000 : Math.min(1200, group.seconds * 150 + 150));

  const GROUPS = F.groups;
  const groupById = (id) => GROUPS.find((g) => g.id === id);
  // How each group reads inside a sentence, plural and singular.
  const PHRASE = {
    neo: ['near-Earth objects', 'near-Earth object'],
    comet: ['comets', 'comet'],
    trojan: ['Jupiter trojans', 'Jupiter trojan'],
    all: ['objects', 'object']
  };
  const inGroup = {
    neo: (o) => o.neo,
    comet: (o) => o.kind === 'comet',
    trojan: (o) => o.cls === 'TJN',
    all: () => true
  };

  const SUGGESTIONS = [
    { q: '2026 QQ8', note: 'exact' },
    { q: 'QQ8' },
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

  const SORTS = {
    earth: "Closest to Earth's orbit",
    jupiter: "Closest to Jupiter's orbit",
    size: 'Largest first',
    name: 'Name (A–Z)'
  };

  const CENTERS = ['Sun', 'Earth', 'Moon', 'Mars', 'Jupiter'];

  const state = {
    phase: 'idle', // idle | lookup | searching | results | detail | notfound | unknown
    query: '',
    scope: null, // the group the last search used
    pickedScope: null, // a group the user chose in the suggestions; otherwise it follows the focus
    allResults: [],
    results: [],
    sort: null, // null follows the focus
    explain: false,
    shown: 25,
    detail: null,
    fromResults: false,
    lastResultId: null,
    center: 'Sun',
    added: [],
    focus: 'Sun',
    speed: 'real',
    token: 0,
    started: 0,
    suggestOpen: false,
    suggestIndex: 0,
    view: null
  };

  // ---------- Helpers ----------

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const norm = (q) => q.trim().replace(/\s+/g, ' ').toLowerCase();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const isAdded = (o) => state.added.some((x) => x.obj.id === o.id);
  const canAdd = (o) => o.per !== null && o.e < 1;
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fmtCount = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.0', '')} million` : n.toLocaleString('en-US'));
  const focusPlanet = () => (state.focus === 'Jupiter' ? 'jupiter' : 'earth');
  // The sort menu offers closeness to the focused planet, plus Earth as a way back.
  // Jupiter only appears when the camera is at Jupiter.
  const sortOptions = () => (focusPlanet() === 'jupiter'
    ? ['jupiter', 'earth', 'size', 'name']
    : ['earth', 'size', 'name']);
  const currentSort = () => (sortOptions().includes(state.sort) ? state.sort : focusPlanet());
  const defaultScope = () => state.pickedScope || (state.focus === 'Jupiter' ? 'trojan' : 'neo');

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

  // One plain group name for each result row.
  function groupPhrase(o) {
    if (o.kind === 'comet') return 'Comet';
    if (o.cls === 'HYA') return 'Interstellar object';
    if (o.neo) return 'Near-Earth asteroid';
    if (o.cls === 'TJN') return 'Jupiter trojan';
    if (['MBA', 'IMB', 'OMB'].includes(o.cls)) return 'Main-belt asteroid';
    if (o.cls === 'MCA') return 'Mars-crossing asteroid';
    if (o.cls === 'TNO') return 'Beyond Neptune';
    if (o.cls === 'CEN') return 'Centaur';
    return 'Asteroid';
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

  function sizeKm(o) {
    if (o.D) return o.D;
    if (o.H !== null) {
      const [lo, hi] = sizeFromH(o.H);
      return Math.sqrt(lo * hi);
    }
    return null;
  }

  // Same shape on every row: measured sizes say "across", estimates say "about".
  function sizeShort(o) {
    if (o.D) return `${fmtLength(o.D)} across`;
    const km = sizeKm(o);
    if (km === null) return 'size unknown';
    return `about ${fmtLength(km).replace(/^(\d+)\.\d/, '$1')}`;
  }

  function sizeLong(o) {
    if (o.D) return { text: `${fmtLength(o.D)} across`, note: 'Measured' };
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

  // MOID: how close the object's orbit comes to a planet's orbit.
  function nearestLine(o, planet = focusPlanet()) {
    const au = planet === 'jupiter' ? o.moidJup : o.moid;
    if (au === null || au === undefined) return null;
    const km = au * 149.6e6;
    const name = planet === 'jupiter' ? "Jupiter's" : "Earth's";
    let text;
    if (planet === 'earth' && km < 4e6) {
      const moons = km / 384400;
      text = `${(Math.round(km / 1000) * 1000).toLocaleString('en-US')} km`;
      return { label: `Closest to ${name} orbit`, text, note: moons < 1 ? `Closer than the Moon (${moons.toFixed(1)} × its distance)` : `${moons.toFixed(1)} × the Moon's distance` };
    }
    text = `${au < 1 ? au.toFixed(2) : au.toFixed(1)} AU`;
    return { label: `Closest to ${name} orbit`, text, note: `${Math.round(km / 1e6).toLocaleString('en-US')} million km` };
  }

  // When the list is sorted by closeness, each row says how close, so the order explains itself.
  function rowNear(o) {
    const s = currentSort();
    if (s !== 'earth' && s !== 'jupiter') return '';
    const n = nearestLine(o, s);
    const planet = s === 'jupiter' ? "Jupiter's" : "Earth's";
    if (!n) return `<span class="result-near">Distance to ${planet} orbit unknown</span>`;
    // Rows use km only; the card adds AU and Moon distances.
    const text = n.text.endsWith(' km') ? n.text : n.note;
    return `<span class="result-near">Passes ${esc(text)} from ${planet} orbit</span>`;
  }

  function sortRows(rows) {
    const s = currentSort();
    const by = {
      earth: (o) => o.moid ?? 99,
      jupiter: (o) => o.moidJup ?? 99,
      size: (o) => -(sizeKm(o) ?? -1),
      name: null
    }[s];
    const copy = rows.slice();
    if (by) copy.sort((a, b) => by(a) - by(b));
    else copy.sort((a, b) => a.display.localeCompare(b.display, 'en', { numeric: true }));
    return copy;
  }

  function findSearch(q) {
    const compact = q.replace(/[^a-z0-9]/g, '');
    if (F.searches[compact]) return compact;
    return Object.keys(F.searches).find((k) => compact.endsWith(k)) || null;
  }

  // ---------- Search flow ----------

  async function runSearch(raw, scopeId) {
    const q = norm(raw);
    if (!q) return;
    closeSuggest();
    const token = ++state.token;
    const group = groupById(scopeId || defaultScope());
    state.query = raw.trim().replace(/\s+/g, ' ');
    state.scope = group.id;
    state.detail = null;
    state.center = 'Sun';

    // Step 1: an exact lookup, which is fast and covers every group.
    state.phase = 'lookup';
    render();
    await wait(LOOKUP_MS[state.speed]);
    if (token !== state.token) return;

    const id = F.aliases[q];
    if (id) {
      openDetail(F.lookups[id], false);
      announce(`Found ${F.lookups[id].display}.`);
      return;
    }

    // Step 2: no single match, so search names containing the text, within the chosen group.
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
    await wait(searchMs(group));
    if (token !== state.token) return;

    const rows = key ? F.searches[key].filter(inGroup[group.id]) : [];
    if (!rows.length) {
      state.phase = 'notfound';
      render();
      return;
    }
    state.allResults = rows;
    state.results = sortRows(rows);
    state.shown = 25;
    state.phase = 'results';
    render();
    announce(`${rows.length} found.`);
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

  // ---------- Suggestions: where to search ----------

  function openSuggest() {
    const q = $('search').value.trim();
    if (!q) return closeSuggest();
    if (!state.suggestOpen) state.suggestIndex = GROUPS.findIndex((g) => g.id === defaultScope());
    state.suggestOpen = true;
    renderSuggest();
  }

  function closeSuggest() {
    state.suggestOpen = false;
    renderSuggest();
  }

  function renderSuggest() {
    const box = $('suggest-box');
    const input = $('search');
    const q = input.value.trim();
    box.hidden = !state.suggestOpen;
    input.setAttribute('aria-expanded', String(state.suggestOpen));
    if (!state.suggestOpen) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    $('suggest-head').textContent = `Search for “${q}” in:`;
    $('suggest').innerHTML = GROUPS.map((g, i) => `
        <li id="opt-${g.id}" role="option" aria-selected="${i === state.suggestIndex}" data-scope="${g.id}">
          <span class="s-main"><b>${esc(g.label)}</b></span>
          <span class="s-meta">${fmtCount(g.count)}</span>
        </li>`).join('');
    input.setAttribute('aria-activedescendant', `opt-${GROUPS[state.suggestIndex].id}`);
  }

  // ---------- Focus and the camera ----------

  let anim = null;

  function setFocus(name) {
    const before = focusPlanet();
    state.focus = name;
    if (focusPlanet() !== before) state.sort = null; // a new place gets its own default sort
    if (state.phase === 'results') state.results = sortRows(state.allResults);
    render();
    moveCamera();
  }

  function moveCamera(instant) {
    const to = window.Sketch.target(state);
    const from = state.view || to;
    if (instant || reducedMotion() || !state.view) {
      state.view = to;
      drawSketch();
      return;
    }
    const start = performance.now();
    const dur = 1100;
    cancelAnimationFrame(anim);
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur);
      const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // ease in and out
      state.view = {
        x: from.x + (to.x - from.x) * k,
        y: from.y + (to.y - from.y) * k,
        extent: Math.exp(Math.log(from.extent) + (Math.log(to.extent) - Math.log(from.extent)) * k)
      };
      drawSketch();
      if (t < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  function drawSketch() {
    window.Sketch.draw($('sketch'), state);
  }

  // ---------- Adding, focusing, removing ----------

  function add(o) {
    if (isAdded(o) || !canAdd(o)) return;
    state.added.push({ obj: o, center: state.center, visible: true });
    render();
    if (state.focus === 'Sun') moveCamera(); // the overview may need to grow
    // No visible notice: the object appears in the view and the list. Screen readers still hear it.
    announce(`Added ${o.display} to the scene.`);
  }

  function flyTo(name) {
    const x = state.added.find((a) => a.obj.display === name);
    if (!x) return; // removed since, e.g. from an older notification
    x.visible = true;
    setFocus(name);
  }

  function remove(o) {
    const i = state.added.findIndex((x) => x.obj.id === o.id);
    if (i < 0) return;
    const [item] = state.added.splice(i, 1);
    const wasFocused = state.focus === o.display;
    if (wasFocused) state.focus = 'Sun';
    render();
    moveCamera();
    toast(
      wasFocused ? `Removed ${o.display}. The view moved to the Sun.` : `Removed ${o.display}.`,
      'Undo',
      () => {
        if (isAdded(o)) return;
        state.added.splice(Math.min(i, state.added.length), 0, item);
        if (wasFocused) state.focus = o.display;
        render();
        moveCamera();
      }
    );
  }

  // ---------- Rendering ----------

  function render() {
    renderResults();
    renderAdded();
    $('focus-name').textContent = state.focus;
    syncFocusControl();
    $('clear').hidden = !$('search').value;
    drawSketch();
  }

  function syncFocusControl() {
    const sel = $('proto-focus');
    const base = ['Sun', 'Earth', 'Jupiter'];
    const names = base.includes(state.focus) ? base : base.concat(state.focus);
    if ([...sel.options].map((o) => o.value).join() !== names.join()) {
      sel.innerHTML = names.map((n) => `<option ${base.includes(n) ? '' : 'disabled'}>${esc(n)}</option>`).join('');
    }
    sel.value = state.focus;
  }

  function chipsHtml() {
    return `<div class="chips">${SUGGESTIONS.map((s) =>
      `<button type="button" class="chip" data-try="${esc(s.q)}">${esc(s.q)}${s.note ? ` <small>${esc(s.note)}</small>` : ''}</button>`
    ).join('')}</div>`;
  }

  function renderResults() {
    const el = $('results');
    const q = esc(state.query);
    const group = state.scope ? groupById(state.scope) : null;
    const where = group && group.id !== 'all' ? esc(PHRASE[group.id][0]) : 'all 1.4 million objects';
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
      case 'searching': {
        const slow = group.id === 'all';
        el.innerHTML = `
          <div class="state" role="status">
            <div class="loading">
              <span class="spinner" aria-hidden="true"></span>
              <div>
                <p class="state-title">No single object is called “${q}”. Searching ${where} for names that contain it…</p>
                ${slow ? '<p class="help">Searching everything can take 10 to 15 seconds. <span data-elapsed>0 s</span></p>' : ''}
              </div>
            </div>
            ${slow ? `<div class="progress" aria-hidden="true"><span></span></div>
            <p style="margin-top:10px"><button type="button" class="text-button" data-action="cancel">Cancel</button></p>` : ''}
          </div>`;
        break;
      }
      case 'notfound':
        el.innerHTML = `
          <div class="state" role="status">
            <p class="state-title">No ${esc(PHRASE[group.id][1])} matches “${q}”.</p>
            ${group.id !== 'all'
              ? `<p class="help">It may be in another group.</p>
                 <p><button type="button" class="button" data-action="everything">Search everything (10–15 s)</button></p>`
              : '<p class="help">Check the spelling, or search by designation, like 2006 RH120.</p>'}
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
        el.innerHTML = resultsHtml(group);
        break;
      case 'detail':
        el.innerHTML = detailHtml(state.detail);
        break;
    }
  }

  function explainHtml() {
    const near = ['earth', 'jupiter'].includes(currentSort()) ? currentSort() : focusPlanet();
    const planet = near === 'jupiter' ? "Jupiter's" : "Earth's";
    return `
      <div class="explain" id="explain">
        <dl>
          <dt>Near-Earth</dt><dd>Comes within 1.3 times Earth's distance from the Sun.</dd>
          <dt>Main belt</dt><dd>Between Mars and Jupiter, where most asteroids are.</dd>
          <dt>Jupiter trojan</dt><dd>Shares Jupiter's orbit, ahead of or behind it.</dd>
          <dt>Comet</dt><dd>Icy; grows a tail near the Sun.</dd>
          <dt>“about 4 km”</dt><dd>Estimated from how bright it is. Measured sizes say “across”.</dd>
          <dt>Passes … from ${planet} orbit</dt><dd>How close the object's path comes to ${planet} path. Sorting follows where the camera is; change it with Sort.</dd>
        </dl>
      </div>`;
  }

  function resultsHtml(group) {
    const rows = state.results.slice(0, state.shown);
    const left = state.results.length - rows.length;
    const n = state.results.length;
    const label = `${n} ${esc(PHRASE[group.id][n === 1 ? 1 : 0])} ${n === 1 ? 'contains' : 'contain'}`;
    return `
      <div class="results-head">
        <p class="results-count">${label} “${esc(state.query)}”</p>
      </div>
      ${group.id !== 'all' ? `<p class="scope-note">Not here? <button type="button" class="text-button" data-action="everything">Search everything</button> (10–15 s)</p>` : ''}
      <div class="results-tools">
        <label class="sort">Sort
          <select id="sort">
            ${sortOptions().map((k) => [k, SORTS[k]]).map(([k, v]) => `<option value="${k}" ${k === currentSort() ? 'selected' : ''}>${esc(v)}</option>`).join('')}
          </select>
        </label>
        <button type="button" class="text-button" data-action="explain" aria-expanded="${state.explain}" aria-controls="explain" style="font-size:12px">What do these mean?</button>
      </div>
      ${state.explain ? explainHtml() : ''}
      <ul class="result-list">
        ${rows.map((o) => `
          <li>
            <button type="button" class="result" data-result="${esc(o.id)}">
              <span class="result-name">${esc(o.display)}
                ${isAdded(o) ? '<span class="badge badge-added">Added</span>' : ''}
              </span>
              <span class="result-meta">${esc(groupPhrase(o))} · ${esc(sizeShort(o))}</span>
              ${rowNear(o)}
            </button>
          </li>`).join('')}
      </ul>
      ${left > 0 ? `<button type="button" class="button more" data-action="more">Show ${Math.min(25, left)} more (${left} not shown)</button>` : ''}`;
  }

  function detailHtml(o) {
    const size = sizeLong(o);
    const orbit = orbitLine(o);
    // Follow the sort the user picked; with a size or name sort, follow the focus.
    const nearPlanet = ['earth', 'jupiter'].includes(currentSort()) ? currentSort() : focusPlanet();
    const nearest = nearestLine(o, nearPlanet);
    const added = isAdded(o);
    const item = state.added.find((x) => x.obj.id === o.id);
    const sub = o.fullName !== o.display && o.fullName !== `(${o.display})` ? o.fullName : '';
    const jpl = `https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(o.id)}`;
    let actions;
    if (!canAdd(o)) {
      actions = `
        <p class="blocked">Can't be added yet: ${esc(o.display)} is passing through the Solar System and never comes back, so there's no orbit around the Sun to draw.</p>
        <button type="button" class="button block" disabled>Add to scene</button>`;
    } else if (added) {
      actions = `
        ${item.center !== 'Sun' ? `<p class="help" style="margin:0 0 8px">Orbit line drawn around ${esc(item.center)}.</p>` : ''}
        <div class="actions">
          <button type="button" class="button primary" data-action="fly">Fly to</button>
          <button type="button" class="button" data-action="remove">Remove</button>
        </div>`;
    } else {
      actions = `
        <details class="more-options">
          <summary>Orbit line drawn around: <b>${esc(state.center)}</b></summary>
          <div class="field">
            <label for="center">Draw the orbit line around</label>
            <select id="center">
              ${CENTERS.map((c) => `<option ${c === state.center ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
            <p class="help">Asteroids and comets go around the Sun, so the line is drawn around it. Choose Earth to see how an object close to Earth moves around it, like 2026 QQ8 in 2026.</p>
          </div>
        </details>
        <button type="button" class="button primary block" data-action="add">Add to scene</button>`;
    }
    return `
      ${state.fromResults ? `<button type="button" class="text-button back" data-action="back">← ${state.results.length} results for “${esc(state.query)}”</button>` : ''}
      <article class="card">
        <h3 class="card-title" tabindex="-1">${esc(o.display)}</h3>
        ${sub ? `<p class="card-sub">${esc(sub)}</p>` : ''}
        <dl class="facts">
          <dt>Type</dt><dd>${esc(typeLine(o))}</dd>
          <dt>Size</dt><dd>${esc(size.text)}${size.note ? `<span class="note">${esc(size.note)}</span>` : ''}</dd>
          <dt>Orbit</dt><dd>${esc(orbit.text)}${orbit.note ? `<span class="note">${esc(orbit.note)}</span>` : ''}</dd>
          ${nearest ? `<dt>Nearest</dt><dd>${esc(nearest.text)} from ${nearPlanet === 'jupiter' ? "Jupiter's" : "Earth's"} orbit<span class="note">${esc(nearest.note)}</span></dd>` : ''}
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
          <button type="button" class="icon-button small danger" data-remove="${i}" aria-label="Remove ${esc(o.display)}" title="Remove">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>
          </button>
          <button type="button" class="added-name" data-open="${i}">
            <strong>${esc(o.display)}</strong>
            <span>${esc(groupPhrase(o))}${x.center !== 'Sun' ? ` · around ${esc(x.center)}` : ''}${focused ? ' · in focus' : ''}</span>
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
    const scope = state.suggestOpen ? GROUPS[state.suggestIndex].id : null;
    if (scope && scope !== defaultScope()) state.pickedScope = scope;
    runSearch($('search').value, scope);
  });

  $('search').addEventListener('input', () => {
    $('clear').hidden = !$('search').value;
    openSuggest();
  });

  $('search').addEventListener('focus', openSuggest);

  $('search').addEventListener('blur', () => setTimeout(closeSuggest, 150));

  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!state.suggestOpen) return openSuggest();
      const n = GROUPS.length;
      state.suggestIndex = (state.suggestIndex + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      renderSuggest();
    } else if (e.key === 'Enter') {
      // Handle Enter here rather than relying on the form's implicit submit.
      e.preventDefault();
      $('search-form').requestSubmit();
    } else if (e.key === 'Escape') {
      if (state.suggestOpen) {
        closeSuggest();
      } else {
        $('search').value = '';
        cancelSearch();
      }
    }
  });

  $('suggest').addEventListener('mousedown', (e) => {
    const li = e.target.closest('[data-scope]');
    if (!li) return;
    e.preventDefault();
    if (li.dataset.scope !== defaultScope()) state.pickedScope = li.dataset.scope;
    runSearch($('search').value, li.dataset.scope);
  });

  $('clear').addEventListener('click', () => {
    $('search').value = '';
    closeSuggest();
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
    } else if (d.action === 'everything') {
      runSearch(state.query, 'all');
    } else if (d.action === 'explain') {
      state.explain = !state.explain;
      render();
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
      openDetail(state.added[+d.open].obj, false);
    } else if (d.fly !== undefined) {
      flyTo(state.added[+d.fly].obj.display);
    } else if (d.visible !== undefined) {
      state.added[+d.visible].visible = t.checked;
      render();
      if (state.focus === 'Sun') moveCamera();
    }
  });

  document.querySelector('.panel').addEventListener('change', (e) => {
    if (e.target.id === 'center') {
      state.center = e.target.value;
      const b = document.querySelector('.more-options summary b');
      if (b) b.textContent = state.center;
    } else if (e.target.id === 'sort') {
      state.sort = e.target.value;
      state.results = sortRows(state.allResults);
      state.shown = 25;
      render();
      $('sort').focus();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.phase === 'detail' && state.fromResults && document.activeElement !== $('search')) {
      backToResults();
    }
  });

  $('speed').addEventListener('change', (e) => { state.speed = e.target.value; });

  $('proto-focus').addEventListener('change', (e) => setFocus(e.target.value));

  $('reset').addEventListener('click', () => {
    Object.assign(state, {
      phase: 'idle', query: '', scope: null, pickedScope: null, allResults: [], results: [], sort: null,
      explain: false, detail: null, added: [], focus: 'Sun', token: state.token + 1
    });
    $('search').value = '';
    $('toasts').innerHTML = '';
    render();
    moveCamera(true);
    $('search').focus();
  });

  window.addEventListener('resize', drawSketch);

  render();
  moveCamera(true);
})();
