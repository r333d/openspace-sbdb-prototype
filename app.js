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

  // Planets the camera can focus on in the prototype; each one can sort results by closeness to its orbit.
  const FOCUS_PLANETS = window.Orbits.PLANETS; // Mercury to Jupiter
  const isPlanet = (k) => FOCUS_PLANETS.includes(k);
  const sortLabel = (k) => (isPlanet(k) ? `Closest to ${k}'s orbit` : { size: 'Largest first', name: 'Name (A–Z)' }[k]);

  // Objects that came within 0.1 AU (15 million km) of Earth in the past year get a toggle to show
  // their path as seen from Earth, which is where their movement makes sense (2026 QQ8 circles us).
  const nearEarthCache = new Map();
  function nearEarthLately(o) {
    if (!canAdd(o)) return false;
    if (!nearEarthCache.has(o.id)) {
      const now = window.Sketch.NOW_JD;
      const path = window.Orbits.relativePath(o, 'Earth', now - 365, now, 120);
      nearEarthCache.set(o.id, Math.min(...path.map((p) => Math.hypot(p[0], p[1], p[2]))) < 0.1);
    }
    return nearEarthCache.get(o.id);
  }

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
    added: [],
    focus: 'Sun',
    speed: 'real',
    token: 0,
    started: 0,
    suggestOpen: false,
    suggestIndex: -1, // the highlighted item in the dropdown; -1 for none
    recent: loadRecent(),
    view: null
  };

  // ---------- Recent searches ----------
  // Kept in the browser here; OpenSpace would keep them with the user's settings.
  // Picking one reopens it from memory, without asking JPL again.

  function loadRecent() {
    try { return JSON.parse(localStorage.getItem('sbdb-recent')) || []; } catch (e) { return []; }
  }

  function remember(item) {
    const key = (r) => (r.type === 'object' ? `o:${r.obj.id}` : `s:${r.query.toLowerCase()}|${r.scope}`);
    state.recent = [item].concat(state.recent.filter((r) => key(r) !== key(item))).slice(0, 6);
    try { localStorage.setItem('sbdb-recent', JSON.stringify(state.recent)); } catch (e) { /* private mode */ }
  }

  function clearRecent() {
    state.recent = [];
    try { localStorage.removeItem('sbdb-recent'); } catch (e) { /* private mode */ }
  }

  function openRecent(r) {
    state.token++;
    closeSuggest();
    if (r.type === 'object') {
      $('search').value = r.obj.display;
      remember(r);
      openDetail(r.obj, false);
      return;
    }
    $('search').value = r.query;
    const key = findSearch(norm(r.query));
    const rows = key ? F.searches[key].filter(inGroup[r.scope]) : [];
    Object.assign(state, { query: r.query, scope: r.scope, detail: null, allResults: rows, results: sortRows(rows), shown: 25 });
    state.phase = rows.length ? 'results' : 'notfound';
    remember(r);
    render();
  }

  // ---------- Helpers ----------

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const norm = (q) => q.trim().replace(/\s+/g, ' ').toLowerCase();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const isAdded = (o) => state.added.some((x) => x.obj.id === o.id);
  const canAdd = (o) => o.per !== null && o.e < 1;
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fmtCount = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.0', '')} million` : n.toLocaleString('en-US'));
  // The planet whose orbit "closest" refers to: the focused planet, or Earth from the Sun or an object.
  const focusPlanet = () => (isPlanet(state.focus) ? state.focus : 'Earth');
  // The sort menu offers closeness to the focused planet, plus Earth as a way back.
  const sortOptions = () => (focusPlanet() === 'Earth'
    ? ['Earth', 'size', 'name']
    : [focusPlanet(), 'Earth', 'size', 'name']);
  const currentSort = () => (sortOptions().includes(state.sort) ? state.sort : focusPlanet());
  // With a size or name sort, distances still refer to the focused planet.
  const nearPlanet = () => (isPlanet(currentSort()) ? currentSort() : focusPlanet());
  const defaultScope = () => state.pickedScope || (focusPlanet() === 'Jupiter' ? 'trojan' : 'neo');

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

  // MOID: how close the object's orbit comes to a planet's orbit. JPL gives it for Earth and Jupiter;
  // for the other planets the panel works it out from both orbits (moid.js), which is good to a few
  // hundred thousand km, so those distances say "about".
  const moidCache = new Map();
  function closeness(o, planet) {
    const jpl = planet === 'Earth' ? o.moid : planet === 'Jupiter' ? o.moidJup : null;
    if (jpl !== null && jpl !== undefined) return { au: jpl, exact: true };
    const key = `${o.id}|${planet}`;
    if (!moidCache.has(key)) moidCache.set(key, window.Orbits.moid(o, planet));
    const au = moidCache.get(key);
    return au === null ? null : { au, exact: false };
  }

  function nearestLine(o, planet = nearPlanet()) {
    const c = closeness(o, planet);
    if (!c) return null;
    const km = c.au * 149.6e6;
    const million = (x) => `${Math.round(x / 1e6).toLocaleString('en-US')} million km`;
    if (!c.exact) {
      const text = km < 1e6 ? 'Less than 1 million km' : `About ${million(km)}`;
      return { text, short: text.toLowerCase(), note: 'Estimated from both orbits' };
    }
    if (planet === 'Earth' && km < 4e6) {
      const moons = km / 384400;
      const text = `${(Math.round(km / 1000) * 1000).toLocaleString('en-US')} km`;
      return { text, short: text, note: moons < 1 ? `Closer than the Moon (${moons.toFixed(1)} × its distance)` : `${moons.toFixed(1)} × the Moon's distance` };
    }
    return { text: `${c.au < 1 ? c.au.toFixed(2) : c.au.toFixed(1)} AU`, short: million(km), note: million(km) };
  }

  // When the list is sorted by closeness, each row says how close, so the order explains itself.
  function rowNear(o) {
    const s = currentSort();
    if (!isPlanet(s)) return '';
    const n = nearestLine(o, s);
    if (!n) return `<span class="result-near">Distance to ${s}'s orbit unknown</span>`;
    // Rows use km only; the card adds AU and Moon distances.
    return `<span class="result-near">Passes ${esc(n.short)} from ${s}'s orbit</span>`;
  }

  function sortRows(rows) {
    const s = currentSort();
    const by = isPlanet(s)
      ? (o) => (closeness(o, s) || { au: 99 }).au
      : { size: (o) => -(sizeKm(o) ?? -1), name: null }[s];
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

    // Step 1: an exact lookup, which is fast and covers every group.
    state.phase = 'lookup';
    render();
    await wait(LOOKUP_MS[state.speed]);
    if (token !== state.token) return;

    const id = F.aliases[q];
    if (id) {
      remember({ type: 'object', obj: F.lookups[id] });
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
    remember({ type: 'search', query: state.query, scope: group.id, count: rows.length });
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

  // ---------- Suggestions: recent searches, and where to search ----------

  function recentText(r) {
    return r.type === 'object' ? r.obj.display : r.query;
  }

  // Empty field: recent searches. While typing: matching recent ones, then the groups to search in.
  function suggestItems() {
    const q = norm($('search').value);
    const recent = q
      ? state.recent.filter((r) => recentText(r).toLowerCase().includes(q)).slice(0, 3)
      : state.recent.slice(0, 5);
    const items = recent.map((r) => ({ kind: 'recent', r }));
    if (q) items.push(...GROUPS.map((g) => ({ kind: 'group', g })));
    return items;
  }

  function openSuggest() {
    const items = suggestItems();
    if (!items.length) return closeSuggest();
    // While typing, the default group is highlighted, so Enter searches. An empty field highlights nothing.
    state.suggestIndex = $('search').value.trim()
      ? items.findIndex((it) => it.kind === 'group' && it.g.id === defaultScope())
      : -1;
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
    const items = suggestItems();
    const option = (it, i) => {
      const sel = i === state.suggestIndex;
      if (it.kind === 'group') {
        return `<div id="opt-${i}" role="option" class="s-item" aria-selected="${sel}" data-idx="${i}">
            <span class="s-main"><b>${esc(it.g.label)}</b></span>
            <span class="s-meta">${fmtCount(it.g.count)}</span>
          </div>`;
      }
      const r = it.r;
      const meta = r.type === 'object'
        ? groupPhrase(r.obj)
        : `${r.count} ${PHRASE[r.scope][r.count === 1 ? 1 : 0]}`;
      const main = r.type === 'object' ? `<b>${esc(r.obj.display)}</b>` : `<b>“${esc(r.query)}”</b>`;
      return `<div id="opt-${i}" role="option" class="s-item" aria-selected="${sel}" data-idx="${i}">
          <span class="s-main">${main}</span>
          <span class="s-meta">${esc(meta)}</span>
        </div>`;
    };
    const recent = items.map((it, i) => [it, i]).filter(([it]) => it.kind === 'recent');
    const groups = items.map((it, i) => [it, i]).filter(([it]) => it.kind === 'group');
    let html = '';
    if (recent.length) {
      html += `<div role="group" aria-labelledby="sg-recent">
          <div class="suggest-head" role="presentation"><span id="sg-recent">Recent searches</span>
            ${q ? '' : '<button type="button" class="text-button s-clear" data-clear-recent tabindex="-1">Clear</button>'}</div>
          ${recent.map(([it, i]) => option(it, i)).join('')}
        </div>`;
    }
    if (groups.length) {
      html += `<div role="group" aria-labelledby="sg-groups">
          <div class="suggest-head" role="presentation" id="sg-groups">Search for “${esc(q)}” in:</div>
          ${groups.map(([it, i]) => option(it, i)).join('')}
        </div>`;
    }
    $('suggest').innerHTML = html;
    $('suggest-note').hidden = !groups.length;
    if (state.suggestIndex >= 0) input.setAttribute('aria-activedescendant', `opt-${state.suggestIndex}`);
    else input.removeAttribute('aria-activedescendant');
  }

  function pickSuggestion(i) {
    const it = suggestItems()[i];
    if (!it) return;
    if (it.kind === 'recent') return openRecent(it.r);
    if (it.g.id !== defaultScope()) state.pickedScope = it.g.id;
    runSearch($('search').value, it.g.id);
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
    state.added.push({ obj: o, fromEarth: false, visible: true });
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
    const base = ['Sun'].concat(FOCUS_PLANETS);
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
    const planet = `${nearPlanet()}'s`;
    return `
      <div class="explain" id="explain">
        <dl>
          <dt>Near-Earth</dt><dd>Comes within 1.3 times Earth's distance from the Sun.</dd>
          <dt>Main belt</dt><dd>Between Mars and Jupiter, where most asteroids are.</dd>
          <dt>Jupiter trojan</dt><dd>Shares Jupiter's orbit, ahead of or behind it.</dd>
          <dt>Comet</dt><dd>Icy; grows a tail near the Sun.</dd>
          <dt>“about 4 km”</dt><dd>Estimated from how bright it is. Measured sizes say “across”.</dd>
          <dt>Passes … from ${planet} orbit</dt><dd>How close the object's path comes to ${planet} path. Sorting follows where the camera is; change it with Sort.${['Earth', 'Jupiter'].includes(nearPlanet()) ? '' : ' JPL gives this for Earth and Jupiter only, so here it is estimated from both orbits.'}</dd>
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
            ${sortOptions().map((k) => `<option value="${k}" ${k === currentSort() ? 'selected' : ''}>${esc(sortLabel(k))}</option>`).join('')}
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
    const planet = nearPlanet();
    const nearest = nearestLine(o, planet);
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
        ${nearEarthLately(o) ? `
          <div class="toggle-field">
            <label class="switch">
              <input type="checkbox" role="switch" data-action="from-earth" ${item.fromEarth ? 'checked' : ''} aria-describedby="from-earth-help">
              <span class="switch-track" aria-hidden="true"></span>
              <span>Show its path as seen from Earth</span>
            </label>
            <p id="from-earth-help" class="help">${item.fromEarth
              ? 'Its path over the past year, around Earth. Approximate: Earth’s pull isn’t included.'
              : 'It has been near Earth this past year. Seen from here, its path circles around us.'}</p>
          </div>` : ''}
        <div class="actions">
          <button type="button" class="button primary" data-action="fly">Fly to</button>
          <button type="button" class="button" data-action="remove">Remove</button>
        </div>`;
    } else {
      actions = `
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
          ${nearest ? `<dt>Nearest</dt><dd>${esc(nearest.text)} from ${planet}'s orbit<span class="note">${esc(nearest.note)}</span></dd>` : ''}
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
            <span>${esc(groupPhrase(o))}${x.fromEarth ? ' · seen from Earth' : ''}${focused ? ' · in focus' : ''}</span>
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
    if (state.suggestOpen && state.suggestIndex >= 0) return pickSuggestion(state.suggestIndex);
    runSearch($('search').value);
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
      const n = suggestItems().length;
      if (state.suggestIndex < 0) state.suggestIndex = e.key === 'ArrowDown' ? 0 : n - 1;
      else state.suggestIndex = (state.suggestIndex + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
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
    e.preventDefault(); // keep focus in the field
    if (e.target.closest('[data-clear-recent]')) {
      clearRecent();
      return closeSuggest();
    }
    const item = e.target.closest('[data-idx]');
    if (item) pickSuggestion(+item.dataset.idx);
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
      const o = state.results.find((x) => x.id === d.result);
      remember({ type: 'object', obj: o });
      openDetail(o, true);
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
    if (e.target.dataset.action === 'from-earth') {
      const item = state.added.find((x) => x.obj.id === state.detail.id);
      item.fromEarth = e.target.checked;
      item.visible = true;
      // Frame the path: focusing the object moves the camera to it, around Earth when the toggle is on.
      state.focus = item.obj.display;
      render();
      moveCamera();
      const sw = document.querySelector('[data-action="from-earth"]');
      if (sw) sw.focus();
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
    clearRecent();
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
