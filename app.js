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

  // Examples for people trying the panel, each showing something different: a minimoon whose path
  // loops around Earth, a famous close pass, a well-measured asteroid, a comet, a visitor passing
  // through, and part of a name (RH120 finds 13 objects). Test cases like a failed search are in
  // the README, not here.
  // Icons for the card's facts, 20 px, drawn with currentColor. Placeholders: a designed set will
  // replace them, so they're kept together here. OpenSpace's own icon file (src/icons/icons.tsx)
  // has none for these ideas yet.
  const icon = (paths) => `<svg class="fact-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  const FACT_ICONS = {
    size: icon('<circle cx="12" cy="12" r="9"/><path d="M7 12h10M9.5 9.5 7 12l2.5 2.5M14.5 9.5 17 12l-2.5 2.5"/>'),
    orbit: icon('<ellipse cx="12" cy="12" rx="10" ry="5.5"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="20.5" cy="9.2" r="1.6" fill="currentColor" stroke="none"/>'),
    close: icon('<path d="M3 21A17 17 0 0 1 20 4"/><path d="M8 22A15 15 0 0 1 22 8" stroke-dasharray="1.5 2.5"/>'),
    observed: icon('<path d="m3.5 13.5 12-6 2 4-12 6z"/><path d="m15.5 7.5 2.5-1.2 2 4-2.5 1.2"/><path d="m10 15.5-3 6M11.5 14.8l3 6.7"/>'),
    pass: icon('<path d="M4 3c10 5 10 13 0 18"/><circle cx="17" cy="12" r="2" fill="currentColor"/>')
  };

  const SUGGESTIONS = [
    { q: '2026 QQ8' },
    { q: 'Apophis' },
    { q: 'Bennu' },
    { q: 'Halley' },
    { q: "'Oumuamua" },
    { q: 'RH120' }
  ];

  // Ready-made searches: a fixed list, written by hand, whose answers JPL gives on the day. Nobody
  // has to keep a list of objects up to date (Alexander, 17 Dec 2026), and a presenter doesn't have
  // to remember what's worth showing (James). The prototype replays answers saved for 6 Dec 2026.
  const READY = [
    { id: 'close', label: 'Close passes in the next 60 days', hint: 'Within 7.5 million km of Earth',
      head: (n) => `${n} close passes in the next 60 days`, sort: 'pass', sortLabel: 'Soonest first' },
    { id: 'new', label: 'Near-Earth objects found in the last 30 days', hint: 'Seen for the first time',
      head: (n) => `${n} near-Earth objects found in the last 30 days`, sort: 'found', sortLabel: 'Newest first' },
    { id: 'comets', label: 'Comets near the Sun', hint: 'Nearest the Sun within 3 months of today',
      head: (n) => `${n} ${n === 1 ? 'comet' : 'comets'} nearest the Sun within 3 months of today`, sort: 'perihelion', sortLabel: 'By date nearest the Sun' },
    { id: 'largest', label: 'Largest asteroids', hint: 'By measured size',
      head: (n) => `The ${n} largest asteroids`, sort: 'size' },
    { id: 'largest-neo', label: 'Largest near-Earth asteroids', hint: 'By measured size',
      head: (n) => `The ${n} largest near-Earth asteroids`, sort: 'size' }
  ].filter((x) => F.ready && F.ready[x.id]);
  const readyById = (id) => READY.find((x) => x.id === id);
  const READY_MS = { real: 1500, fast: 300 }; // a filtered query takes JPL about a second or two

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
  const sortLabel = (k) => (isPlanet(k) ? `Closest to ${k}'s orbit`
    : { size: 'Largest first', name: 'Name (A–Z)' }[k] || (READY.find((x) => x.sort === k) || {}).sortLabel);

  // Objects whose orbit comes within 0.05 AU of Earth's get a switch to show their path as seen
  // from Earth: for an object travelling alongside Earth, like 2026 QQ8, that's where its movement
  // makes sense (it circles us). The card then says how near it is on the current date.
  const passesNearEarth = (o) => canAdd(o) && o.moid != null && o.moid < 0.05;

  // ---------- Dates ----------

  const AU_KM = 149.6e6;
  const jdToDate = (jd) => new Date((jd - 2440587.5) * 86400000);
  const dateToJd = (d) => d.getTime() / 86400000 + 2440587.5;
  // The sketch's planet positions are good from 1800 to 2050.
  const JD_MIN = dateToJd(new Date(Date.UTC(1800, 0, 1)));
  const JD_MAX = dateToJd(new Date(Date.UTC(2050, 11, 31, 23, 59)));
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDay(jd) {
    const d = jdToDate(jd);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  }
  function fmtDist(au) {
    const km = au * AU_KM;
    if (km < 1e6) return `${(Math.round(km / 1000) * 1000).toLocaleString('en-US')} km`;
    if (km >= 1e9) return `${(km / 1e9).toFixed(1)} billion km`;
    return `${(km / 1e6).toFixed(km < 1e7 ? 1 : 0)} million km`;
  }

  // How sure JPL is about a close pass. JPL gives the distance's range and the time's uncertainty
  // (both 3-sigma: it's almost certainly inside them). Most passes are known to a few minutes and a
  // few km, so only wide ones are worth saying: a distance range over 10% of the distance, or a date
  // uncertain by a day or more.
  function passRange(p) {
    const wide = p.min != null && p.max != null && p.max > p.min * 1.1;
    const days = p.sigmaMin != null && p.sigmaMin >= 1440 ? Math.max(1, Math.round(p.sigmaMin / 1440)) : 0;
    return { wide, days, uncertain: wide || days > 0 };
  }
  const plusDays = (days) => (days ? ` ± ${days} ${days === 1 ? 'day' : 'days'}` : '');
  // "3.3 to 37 million km"; "480,000 to 900,000 km"; mixed units name both.
  function fmtDistRange(min, max) {
    const [a, b] = [fmtDist(min), fmtDist(max)];
    const unit = (x) => x.replace(/^[\d.,]+ /, '');
    return unit(a) === unit(b) ? `${a.replace(/ .*/, '')} to ${b}` : `${a} to ${b}`;
  }
  const moonsText = (au) => { const m = (au * AU_KM) / 384400; return m < 10 ? m.toFixed(1) : String(Math.round(m)); };

  // "3.6 years", "76 years"; very long orbits are only known roughly, so they get three digits.
  function fmtYears(y) {
    return `${y < 10 ? y.toFixed(1) : (y < 1000 ? Math.round(y) : Number(y.toPrecision(3))).toLocaleString('en-US')} years`;
  }

  const state = {
    phase: 'idle', // idle | lookup | searching | results | detail | notfound | unknown
    query: '',
    scope: null, // the group the last search used
    ready: null, // the ready-made search shown, if any
    partial: false, // results are only the saved objects that contain the text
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
    time: window.Sketch.NOW_JD, // the simulation date (Julian date)
    playing: false,
    rate: 30.44, // days per second
    whyOpen: false, // "Why?" under the path seen from Earth, kept open once opened
    bandWhyOpen: false, // "More detail" under the bands of where it could be, kept open the same way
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

  async function openRecent(r) {
    const token = ++state.token;
    closeSuggest();
    if (r.type === 'object') {
      $('search').value = r.obj.display;
      remember(r);
      openDetail(r.obj, false);
      return;
    }
    $('search').value = r.query;
    await namedReady;
    if (token !== state.token) return;
    const { rows, partial } = searchRows(norm(r.query), r.scope);
    Object.assign(state, { query: r.query, scope: r.scope, ready: null, detail: null, partial, allResults: rows, results: sortRows(rows), shown: 25 });
    state.phase = rows.length ? 'results' : 'notfound';
    remember(r);
    render();
  }

  // ---------- Helpers ----------

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const norm = (q) => q.trim().replace(/\s+/g, ' ').toLowerCase();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const isAdded = (o) => state.added.some((x) => x.obj.id === o.id);
  // Objects passing through once (a hyperbola, like 'Oumuamua) can be added too: their path is drawn
  // around when they visited, instead of an orbit.
  const isPassing = (o) => window.Orbits.passingThrough(o);
  const canAdd = (o) => (o.per !== null && o.e < 1) || isPassing(o);
  const visitTime = (o) => window.Orbits.perihelionTime(o);
  const visitFar = (o) => Math.abs(state.time - visitTime(o)) > 365; // the visit isn't around the current date
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fmtCount = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.0', '')} million` : n.toLocaleString('en-US'));
  // The planet whose orbit "closest" refers to: the focused planet, or Earth from the Sun or an object.
  const focusPlanet = () => (isPlanet(state.focus) ? state.focus : 'Earth');
  // The sort menu offers closeness to the focused planet, plus Earth as a way back.
  // A ready-made search keeps its own order first (soonest, newest…), and offers the usual ones.
  const sortOptions = () => {
    const base = focusPlanet() === 'Earth' ? ['Earth', 'size', 'name'] : [focusPlanet(), 'Earth', 'size', 'name'];
    const own = state.ready && readyById(state.ready).sort;
    return own ? [own].concat(base.filter((k) => k !== own)) : base;
  };
  const currentSort = () => (sortOptions().includes(state.sort) ? state.sort
    : (state.ready ? readyById(state.ready).sort : focusPlanet()));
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
    if (km >= 1) return `${km >= 10 ? Math.round(km).toLocaleString('en-US') : km.toFixed(1)} km`;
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
  function sizeLong(o) {
    if (o.D) return { text: `${fmtLength(o.D)} across`, note: 'Measured' };
    if (o.H !== null) {
      const [lo, hi] = sizeFromH(o.H);
      return { text: `About ${fmtLength(lo).replace(/ (m|km)$/, '')}–${fmtLength(hi)}`, note: 'Estimated from how bright it is' };
    }
    return { text: 'Unknown', note: o.kind === 'comet' ? 'Comets are hidden in their own dust and gas' : '' };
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

  // Rows are short: the name with its group, then each value with a few words and the card's icon.
  // "~" marks an estimate.
  function groupShort(o) {
    return { 'Near-Earth asteroid': 'Near-Earth', 'Main-belt asteroid': 'Main belt', 'Mars-crossing asteroid': 'Mars-crossing' }[groupPhrase(o)] || groupPhrase(o);
  }

  function rowFact(icon, value, words, hidden = '') {
    return `<span class="row-fact">${FACT_ICONS[icon]}<span>${esc(value)} ${esc(words)}${hidden ? `<span class="visually-hidden">${esc(hidden)}</span>` : ''}</span></span>`;
  }

  function rowSize(o) {
    if (o.D) return rowFact('size', fmtLength(o.D), 'across');
    const km = sizeKm(o);
    return km === null ? '' : rowFact('size', `~${fmtLength(km).replace(/^(\d+)\.\d/, '$1')}`, 'across', ', estimated');
  }

  // When the list is sorted by closeness, each row says how close, so the order explains itself.
  // Same format as the card.
  function rowNear(o) {
    const s = currentSort();
    if (!isPlanet(s)) return '';
    const c = closeness(o, s);
    if (!c) return rowFact('close', 'Unknown distance', `from ${s}'s orbit`);
    return c.exact
      ? rowFact('close', fmtDist(c.au), `from ${s}'s orbit`)
      : rowFact('close', `~${nearestLine(o, s).text.replace(/^About /, '')}`, `from ${s}'s orbit`, ', estimated');
  }

  // In a ready-made search, each row starts with what the search is about: when it passes, when it
  // was found, when it's nearest the Sun.
  function rowReady(o) {
    const day = (jd) => fmtDay(jd).replace(/ \d{4}$/, (y) => (jdToDate(jd).getUTCFullYear() === jdToDate(window.Sketch.NOW_JD).getUTCFullYear() ? '' : y));
    if (state.ready === 'close') {
      const p = nextPass(o);
      if (!p) return '';
      const u = passRange(p);
      const dist = u.wide ? `${moonsText(p.min)} to ${moonsText(p.max)}` : moonsText(p.dist);
      return rowFact('pass', `${day(p.jd)}${plusDays(u.days)}`, `· ${dist} × the Moon’s distance`);
    }
    if (state.ready === 'new' && o.firstObs != null) return rowFact('observed', `Found ${day(o.firstObs)}`, '');
    if (state.ready === 'comets' && o.tp != null) return rowFact('orbit', `Nearest the Sun ${day(o.tp)}`, '');
    return '';
  }

  function sortRows(rows) {
    const s = currentSort();
    const by = isPlanet(s)
      ? (o) => (closeness(o, s) || { au: 99 }).au
      : {
        size: (o) => -(sizeKm(o) ?? -1),
        name: null,
        pass: (o) => (nextPass(o) || { jd: Infinity }).jd,
        found: (o) => -(o.firstObs ?? 0),
        perihelion: (o) => o.tp ?? Infinity
      }[s];
    const copy = rows.slice();
    if (by) copy.sort((a, b) => by(a) - by(b));
    else copy.sort((a, b) => a.display.localeCompare(b.display, 'en', { numeric: true }));
    return copy;
  }

  function findSearch(q) {
    const compact = q.replace(/[^a-z0-9]/g, '');
    if (F.searches[compact]) return compact;
    // "2006 RH120" and "433 Eros" contain a saved search; "Anteros" only looks like it does.
    return Object.keys(F.searches).find((k) => compact.endsWith(k) && /^\d+$/.test(compact.slice(0, -k.length))) || null;
  }

  // Every object with a name (data/named.js, a few MB) loads in the background; a search waits for
  // it. If it can't load, the saved searches still work.
  const namedReady = new Promise((done) => {
    const s = document.createElement('script');
    s.src = 'data/named.js?v=56';
    s.onload = s.onerror = done;
    document.head.append(s);
  });

  // The rows are short arrays, in the order tools/build-named.py writes them.
  function namedObjects() {
    const N = window.NAMED;
    if (!N) return [];
    return N.rows.map(([id, name, extra, cls, flags, D, H, a, e, i, om, w, ma, epoch, per, moid, moidJup, first, last]) => {
      const comet = (flags & 4) !== 0;
      const fullName = extra.startsWith('=') ? extra.slice(1) : `${id} ${name}${extra ? ` (${extra})` : ''}`;
      return {
        id, name, fullName, display: comet ? fullName : name, kind: comet ? 'comet' : 'asteroid', cls: N.classes[cls],
        neo: (flags & 1) !== 0, pha: (flags & 2) !== 0, D, H, a, e, i, om, w, ma, epoch: epoch ?? N.epoch, per, moid, moidJup,
        firstObs: first === null ? null : first + 0.5, lastObs: last === null ? null : last + 0.5
      };
    });
  }

  // JPL opens an object directly when exactly one has that name or number, as in "Vesta" or "4".
  // Two or more ("Halley" is a comet and an asteroid) become a list.
  let byExactName = null;
  function exactMatch(q) {
    if (F.aliases[q]) return F.lookups[F.aliases[q]];
    if (!window.NAMED) return null;
    if (!byExactName) {
      byExactName = new Map();
      const put = (k, o) => { const key = norm(k); byExactName.set(key, (byExactName.get(key) || new Set()).add(o)); };
      savedObjects().filter((o) => o.name).forEach((o) => {
        [o.id, o.name, o.fullName, o.fullName.split(' (')[0]].forEach((k) => put(k, o));
      });
    }
    const hits = byExactName.get(q);
    return hits && hits.size === 1 ? [...hits][0] : null;
  }

  // Every object the prototype has, once each: the named ones, the rows of all saved searches and
  // the lookups. Later ones win, because they know more (close approaches).
  let allSaved = null;
  function savedObjects() {
    if (allSaved) return allSaved;
    const byId = new Map(namedObjects().map((o) => [o.id, o]));
    Object.values(F.ready || {}).flat().concat(Object.values(F.searches).flat(), Object.values(F.lookups)).forEach((o) => {
      byId.set(o.id, { ...o, name: (byId.get(o.id) || {}).name });
    });
    const all = [...byId.values()];
    if (window.NAMED) allSaved = all; // not kept until the named ones have loaded
    return all;
  }

  // The rows for a search. A saved JPL answer if there is one; otherwise, for a partial name like
  // "apo", the saved objects whose names contain it. That's only part of what JPL would return,
  // so the results say so (partial: true).
  function searchRows(q, groupId) {
    const key = findSearch(q);
    if (key) return { rows: F.searches[key].filter(inGroup[groupId]), partial: false, known: true };
    const compact = q.replace(/[^a-z0-9]/g, '');
    if (compact.length < 2) return { rows: [], partial: true, known: false };
    const hit = (o) => o.fullName.toLowerCase().includes(q) || o.fullName.toLowerCase().replace(/[^a-z0-9]/g, '').includes(compact);
    const any = savedObjects().filter(hit);
    return { rows: any.filter(inGroup[groupId]), partial: true, known: any.length > 0 };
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
    state.ready = null;
    state.detail = null;

    // Step 1: an exact lookup, which is fast and covers every group.
    state.phase = 'lookup';
    render();
    await Promise.all([wait(LOOKUP_MS[state.speed]), namedReady]);
    if (token !== state.token) return;

    const exact = exactMatch(q);
    if (exact) {
      remember({ type: 'object', obj: exact });
      openDetail(exact, false);
      announce(`Found ${exact.display}.`);
      return;
    }

    // Step 2: no single match, so search names containing the text, within the chosen group.
    const found = searchRows(q, group.id);
    state.partial = found.partial;
    if (!found.known && q !== 'xyz123') {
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

    const rows = found.rows;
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

  // A ready-made search: no text to match, so it goes straight to JPL and lists what comes back.
  async function runReady(id) {
    const def = readyById(id);
    closeSuggest();
    const token = ++state.token;
    $('search').value = '';
    Object.assign(state, { query: def.label, scope: null, ready: id, detail: null, partial: false, sort: null, phase: 'searching' });
    render();
    await wait(READY_MS[state.speed]);
    if (token !== state.token) return;
    const rows = F.ready[id];
    Object.assign(state, { allResults: rows, results: sortRows(rows), shown: 25, phase: 'results' });
    render();
    announce(`${def.head(rows.length)}.`);
    const h = document.querySelector('.results-count');
    if (h) h.focus();
  }

  // The next close pass on or after the prototype's today, from JPL's list.
  function nextPass(o) {
    return (o.approaches || []).filter((a) => a.jd >= window.Sketch.NOW_JD - 0.5).sort((a, b) => a.jd - b.jd)[0] || null;
  }

  // Back to the panel's home view, where the added objects are listed.
  // With nothing added, a ready-made search leads back to the list it came from.
  function homeLink() {
    if (state.added.length) return `<button type="button" class="text-button back" data-action="home">← Added objects (${state.added.length})</button>`;
    return state.ready ? '<button type="button" class="text-button back" data-action="home">← Ready-made searches</button>' : '';
  }

  function goHome() {
    const from = state.ready;
    state.token++;
    $('search').value = '';
    closeSuggest();
    state.phase = 'idle';
    state.ready = null;
    render();
    const back = !state.added.length && from && document.querySelector(`[data-ready="${CSS.escape(from)}"]`);
    (back || $('added-title')).focus();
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

  // Empty field: recent searches, then the ready-made ones. While typing: matching recent ones,
  // then the groups to search in.
  function suggestItems() {
    const q = norm($('search').value);
    const recent = q
      ? state.recent.filter((r) => recentText(r).toLowerCase().includes(q)).slice(0, 3)
      : state.recent.slice(0, 3);
    const items = recent.map((r) => ({ kind: 'recent', r }));
    if (q) items.push(...GROUPS.map((g) => ({ kind: 'group', g })));
    else items.push(...READY.map((x) => ({ kind: 'ready', x })));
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
      if (it.kind === 'ready') {
        return `<div id="opt-${i}" role="option" class="s-item" aria-selected="${sel}" data-idx="${i}">
            <span class="s-main"><b>${esc(it.x.label)}</b></span>
          </div>`;
      }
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
    const ready = items.map((it, i) => [it, i]).filter(([it]) => it.kind === 'ready');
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
    if (ready.length) {
      html += `<div role="group" aria-labelledby="sg-ready">
          <div class="suggest-head" role="presentation" id="sg-ready">Ready-made searches</div>
          ${ready.map(([it, i]) => option(it, i)).join('')}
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
    if (it.kind === 'ready') return runReady(it.x.id);
    if (it.g.id !== defaultScope()) state.pickedScope = it.g.id;
    runSearch($('search').value, it.g.id);
  }

  // ---------- Focus and the camera ----------

  let anim = null;
  let cameraMoving = false;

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
      cameraMoving = false;
      drawSketch();
      return;
    }
    cameraMoving = true;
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
      else cameraMoving = false;
    };
    anim = requestAnimationFrame(step);
  }

  function drawSketch() {
    window.Sketch.draw($('sketch'), state);
    describeSketch();
  }

  // The view in words, for screen readers: the date, the focus, and what's drawn.
  function describeSketch() {
    const shown = state.added.filter((x) => x.visible)
      .map((x) => x.obj.display + (x.fromEarth ? ' (its path seen from Earth)' : ''));
    const date = runningDate() || fmtDay(state.time);
    const text = `Sketch of the 3D view ${/^\d+ /.test(date) ? 'on' : 'in'} ${date}, centred on ${state.focus}. ` +
      (shown.length ? `Showing ${shown.join(', ')}.` : 'No objects shown yet.');
    const c = $('sketch');
    if (c.getAttribute('aria-label') !== text) c.setAttribute('aria-label', text);
  }

  // ---------- Time ----------
  // Like OpenSpace's Time panel: play forwards or backwards at a chosen speed, or jump to a date.
  // Everything in the sketch follows the date; the camera follows its focus.

  let playFrame = null;
  let lastFrame = 0;
  let lastStatus = 0;
  let weekStart = 0; // the date the weekly steps count from

  function setTime(jd) {
    const clamped = Math.min(JD_MAX, Math.max(JD_MIN, jd));
    state.time = clamped;
    $('time-limit').classList.toggle('at-limit', clamped !== jd);
    return clamped === jd;
  }

  function play() {
    if (state.playing) return;
    state.playing = true;
    weekStart = state.time;
    lastFrame = performance.now();
    playFrame = requestAnimationFrame(frame);
    updateTimeUI();
    updatePathStatus();
  }

  function pause() {
    state.playing = false;
    cancelAnimationFrame(playFrame);
    updateTimeUI();
    describeSketch(); // back to the full date
    updatePathStatus();
  }

  function frame(now) {
    const dt = Math.min(0.25, (now - lastFrame) / 1000); // no big leap after the tab was hidden
    lastFrame = now;
    if (!setTime(state.time + state.rate * dt)) {
      pause(); // reached 1800 or 2050
    }
    followFocus();
    drawSketch();
    updateTimeUI();
    if (now - lastStatus > 1000) updatePathStatus(); // the card's distance line, once a second
    if (state.playing) playFrame = requestAnimationFrame(frame);
  }

  // The card's lines under "Show its path as seen from Earth". The text and the button are updated
  // separately, so a new distance never replaces a button someone is clicking or has focused.
  function updatePathStatus() {
    lastStatus = performance.now();
    const el = $('path-status');
    const item = state.detail && state.added.find((x) => x.obj.id === state.detail.id);
    if (!el || !item) return;
    const fresh = document.createElement('div');
    fresh.innerHTML = pathStatusHtml(state.detail, item);
    for (const part of ['.status-text', '.status-jump']) {
      const now = el.querySelector(part);
      const next = fresh.querySelector(part);
      if (!now || !next || now.innerHTML === next.innerHTML) continue;
      const hadFocus = now.contains(document.activeElement);
      now.innerHTML = next.innerHTML;
      if (hadFocus) (now.querySelector('button, summary') || $('time-play')).focus();
    }
  }

  // While time runs, keep the focus in the middle of the view at the same zoom.
  function followFocus() {
    if (state.focus === 'Sun' || cameraMoving || !state.view) return;
    const t = window.Sketch.target(state);
    state.view = { x: t.x, y: t.y, extent: state.view.extent };
  }

  // While time runs, only the parts of the date that change about once a second or slower: the year
  // at 1 year per second, the month at 1 month per second, the day at 1 day per second. At 1 week per
  // second the day moves a week at a time (6, 13, 20 Dec), counted from where that speed started.
  // Anything faster is a blur. Returns null when paused, for the full date and time.
  function runningDate() {
    if (!state.playing) return null;
    const speed = Math.abs(state.rate); // days per second
    if (speed === 7) {
      const weeks = Math.trunc((state.time - weekStart) / 7);
      return fmtDay(weekStart + weeks * 7);
    }
    const day = fmtDay(state.time);
    return speed > 31 ? day.slice(-4) : speed > 1 ? day.replace(/^\d+ /, '') : day;
  }

  function updateTimeUI() {
    const d = jdToDate(state.time);
    const running = runningDate();
    $('time-value').textContent = running || d.toUTCString();
    const rateText = $('time-rate').selectedOptions[0].textContent;
    $('time-hint').textContent = `Time · ${state.playing ? rateText : 'paused'}`;
    $('time-readout').textContent = running || `${fmtDay(state.time)}, ${d.toISOString().slice(11, 16)} UTC`;
    $('time-play').textContent = state.playing ? 'Pause' : 'Play';
    $('time-play').setAttribute('aria-pressed', String(state.playing));
    // The field is for choosing a date, so it holds still while time runs and catches up on pause.
    if (!state.playing && document.activeElement !== $('time-date')) $('time-date').value = d.toISOString().slice(0, 10);
  }

  // After a jump in time: redraw everything and move the camera to the focus there.
  function jumpTo(jd) {
    setTime(jd);
    render();
    moveCamera();
  }

  // ---------- Adding, focusing, removing ----------

  function add(o) {
    if (isAdded(o) || !canAdd(o)) return;
    state.added.push({ obj: o, fromEarth: false, pathDays: 365, visible: true });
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
    updateTimeUI();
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
      `<button type="button" class="chip" data-try="${esc(s.q)}">${esc(s.q)}</button>`
    ).join('')}</div>`;
  }

  // The ready-made searches in the empty panel. Also in the search field's dropdown, so they're
  // there once objects are added.
  function readyHtml() {
    if (!READY.length) return '';
    return `<h3 class="ready-title" id="ready-title">Ready-made searches</h3>
      <ul class="ready-list" aria-labelledby="ready-title">
        ${READY.map((x) => `<li><button type="button" class="ready" data-ready="${esc(x.id)}">
          <span class="ready-label">${esc(x.label)}</span>
          <span class="ready-hint">${esc(x.hint)}</span>
        </button></li>`).join('')}
      </ul>`;
  }

  let artPlayed = false; // the empty state's rock glides only the first time it's shown
  function renderResults() {
    const el = $('results');
    const q = esc(state.query);
    const group = state.scope ? groupById(state.scope) : null;
    const where = group && group.id !== 'all' ? esc(PHRASE[group.id][0]) : `all ${fmtCount(groupById('all').count)} objects`;
    switch (state.phase) {
      case 'idle':
        // The rock glides once per visit; later redraws show it still.
        el.innerHTML = state.added.length ? '' : `
          <div class="empty">
            <svg class="empty-art${artPlayed ? ' played' : ''}" viewBox="0 0 120 72" width="120" height="72" aria-hidden="true">
              <g class="art-stars"><circle cx="9" cy="10" r="1.2"/><circle cx="112" cy="9" r="1.6"/><circle cx="104" cy="66" r="1.2"/></g>
              <ellipse cx="60" cy="38" rx="50" ry="24" class="art-orbit"/>
              <circle cx="60" cy="38" r="7" class="art-sun"/>
              <g class="art-rays"><line x1="70.0" y1="38.0" x2="73.0" y2="38.0"/><line x1="67.1" y1="45.1" x2="69.2" y2="47.2"/><line x1="60.0" y1="48.0" x2="60.0" y2="51.0"/><line x1="52.9" y1="45.1" x2="50.8" y2="47.2"/><line x1="50.0" y1="38.0" x2="47.0" y2="38.0"/><line x1="52.9" y1="30.9" x2="50.8" y2="28.8"/><line x1="60.0" y1="28.0" x2="60.0" y2="25.0"/><line x1="67.1" y1="30.9" x2="69.2" y2="28.8"/></g>
              <g class="art-rock" transform="translate(85 17.2)">
                <g transform="rotate(-12)">
                  <path d="M-9-1C-9.5-5-5-7.5-.5-6.8 2-6.5 3.5-7.6 6-6.6 9-5.3 10-1.8 8.8 1.4 7.6 4.6 4.2 6.6.3 6.4-2.5 6.3-4 7.2-6.4 6-8.8 4.8-8.7 2-9-1Z"/>
                  <circle cx="-3" cy="-1.5" r="2"/><circle cx="3.8" cy="2" r="1.2"/>
                </g>
              </g>
            </svg>
            <p class="empty-title">Add asteroids and comets</p>
            <p class="empty-text">Search NASA/JPL's ${fmtCount(groupById('all').count)} by name or designation. Each one appears in the view with its orbit.</p>
            ${readyHtml()}
            <p class="empty-try">Or try a name:</p>
            ${chipsHtml()}
          </div>`;
        if (!state.added.length) artPlayed = true;
        break;
      case 'lookup':
        el.innerHTML = `
          <div class="state loading" role="status">
            <span class="spinner" aria-hidden="true"></span>
            <div><p class="state-title">Looking up “${q}”…</p></div>
          </div>`;
        break;
      case 'searching': {
        if (state.ready) {
          el.innerHTML = `
            <div class="state loading" role="status">
              <span class="spinner" aria-hidden="true"></span>
              <div><p class="state-title">Asking JPL: ${esc(readyById(state.ready).label.replace(/^./, (c) => c.toLowerCase()))}…</p></div>
            </div>`;
          break;
        }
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
            <p class="state-actions"><button type="button" class="button" data-action="cancel">Cancel search</button></p>` : ''}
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
            <p class="help">It can't reach JPL from a web page, so it only has the objects with a name, and a few others, saved in Dec 2026. Try a name, or one of these:</p>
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

  // "What do these mean?" mirrors the rows: groups are words on the right of each row, so they're
  // explained in words; values carry an icon in the row, so they carry the same icon here. Only the
  // groups in the current results are listed.
  const GROUP_MEANINGS = [
    ['Near-Earth', "Comes within 1.3 times Earth's distance from the Sun."],
    ['Mars-crossing', "Crosses Mars's orbit, between the main belt and Earth."],
    ['Main belt', "Between Mars and Jupiter, where most asteroids are."],
    ['Jupiter trojan', "Shares Jupiter's orbit, ahead of or behind it."],
    ['Comet', "Icy; grows a tail near the Sun."],
    ['Centaur', "Between Jupiter and Neptune."],
    ['Beyond Neptune', "Orbits further out than Neptune."],
    ['Interstellar object', "From outside the Solar System, passing through once."],
  ];

  function explainHtml() {
    const s = currentSort();
    const present = new Set(state.results.map(groupShort));
    const groups = GROUP_MEANINGS.filter(([g]) => present.has(g));
    const term = (t, d) => `<dt>${t}</dt><dd>${esc(d)}</dd>`;
    const near = isPlanet(s)
      ? term(`${FACT_ICONS.close}${esc(`From ${s}'s orbit`)}`,
        `How close the object's path comes to ${s}'s path. The list is sorted by it; change that with Sort.${['Earth', 'Jupiter'].includes(s) ? '' : ' JPL gives this for Earth and Jupiter only, so here it is estimated from both orbits.'}`)
      : '';
    return `
      <div class="explain" id="explain">
        ${groups.length ? `<h4 class="explain-head">Groups</h4><dl>${groups.map(([g, d]) => term(esc(g), d)).join('')}</dl>` : ''}
        <h4 class="explain-head">Values</h4>
        <dl class="explain-values">
          ${term(`${FACT_ICONS.size}Across`, 'Its size. “~” means estimated from how bright it is: most small objects have no measured size.')}
          ${near}
        </dl>
      </div>`;
  }

  function resultsHtml(group) {
    const rows = state.results.slice(0, state.shown);
    const left = state.results.length - rows.length;
    const n = state.results.length;
    const ready = state.ready && readyById(state.ready);
    const head = ready
      ? esc(ready.head(n))
      : `${n} ${esc(PHRASE[group.id][n === 1 ? 1 : 0])} ${n === 1 ? 'contains' : 'contain'} “${esc(state.query)}”`;
    return `
      ${homeLink()}
      <div class="results-head">
        <p class="results-count" tabindex="-1">${head}</p>
      </div>
      ${ready ? '<p class="scope-note">JPL’s answer for 6 Dec 2026, the prototype’s “today”. In OpenSpace it would be today’s.</p>' : ''}
      ${state.partial ? '<p class="scope-note">This prototype has the objects with a name, and a few others. JPL would also search all the unnamed ones.</p>' : ''}
      ${!ready && group.id !== 'all' ? `<p class="scope-note">Not here? <button type="button" class="text-button in-text" data-action="everything">Search everything</button> (10–15 s)</p>` : ''}
      <div class="results-tools">
        <label class="sort">Sort
          <select id="sort">
            ${sortOptions().map((k) => `<option value="${k}" ${k === currentSort() ? 'selected' : ''}>${esc(sortLabel(k))}</option>`).join('')}
          </select>
        </label>
        <button type="button" class="disclosure" data-action="explain" aria-expanded="${state.explain}" aria-controls="explain">What do these mean?</button>
      </div>
      ${state.explain ? explainHtml() : ''}
      <ul class="result-list">
        ${rows.map((o) => `
          <li>
            <button type="button" class="result" data-result="${esc(o.id)}">
              <span class="result-top">
                <span class="result-name">${esc(o.display)}
                  ${isAdded(o) ? '<span class="badge badge-added">Added</span>' : ''}
                </span>
                <span class="result-group">${esc(groupShort(o))}</span>
              </span>
              <span class="result-facts">${rowReady(o)}${rowSize(o)}${rowNear(o)}</span>
            </button>
          </li>`).join('')}
      </ul>
      ${left > 0 ? `<button type="button" class="button more" data-action="more">Show ${Math.min(25, left)} more (${left} not shown)</button>` : ''}`;
  }

  // When telescopes saw the object. Outside those dates its path is estimated, drawn dotted.
  function observedParts(o) {
    if (o.firstObs == null || o.lastObs == null) return null;
    const days = Math.round(o.lastObs - o.firstObs);
    const [a, b] = [jdToDate(o.firstObs), jdToDate(o.lastObs)];
    const text = days < 730
      ? `${fmtDay(o.firstObs).replace(/ \d{4}$/, a.getUTCFullYear() === b.getUTCFullYear() ? '' : ` ${a.getUTCFullYear()}`)} – ${fmtDay(o.lastObs)}`
      : `${a.getUTCFullYear()} – ${b.getUTCFullYear()}`;
    const note = days < 730 ? `${days} days. Before and after, its path is estimated.` : 'Outside these years, its path is estimated.';
    return { text, note, days };
  }

  // Close passes: JPL's close approaches to Earth within 0.05 AU (7.5 million km). JPL works these
  // out with the planets' pull, unlike the sketch.
  function approachesOf(o) {
    return (o.approaches || []).filter((a) => a.jd != null && a.dist < 0.05).sort((a, b) => a.jd - b.jd);
  }

  // What the card says under the switch: how near the object is on the current date, and a way to
  // a date when it's near, using JPL's close approaches.
  // Under the path, for objects JPL is unsure about: a short legend for the bands, with their
  // chances, and the longer story behind "More detail", which stays open once opened.
  function bandLine(o) {
    if (!window.Sketch.hasSpread(o)) return '';
    const obs = observedParts(o);
    const seen = obs && obs.days < 730
      ? `Telescopes saw it for only ${obs.days} days, in ${jdToDate(o.lastObs).getUTCFullYear()}, so its path isn't known exactly.`
      : "Its path isn't known exactly.";
    const pass = approachesOf(o).find((a) => a.jd > state.time - 0.5) || approachesOf(o).pop();
    const card = pass && passRange(pass).wide
      ? ` The range on the card, ${fmtDistRange(pass.min, pass.max)}, is wider: it's where JPL is almost certain it passes.`
      : '';
    const more = `${seen} Of ${o.spread.variants.length} possible paths that fit what was seen, half are inside the darker band and 9 in 10 inside the lighter one.${card} The bands aren't the object's size.`;
    return `<p class="help legend-chances">Where it could be:
        <span class="legend-chance"><span class="legend-band inner"></span>50% chance</span>
        <span class="legend-chance"><span class="legend-band outer"></span>90% chance</span></p>
      <details class="why" data-why-band ${state.bandWhyOpen ? 'open' : ''}><summary>More detail<span class="visually-hidden"> about where it could be</span></summary><p>${esc(more)}</p></details>`;
  }

  function pathStatusHtml(o, item) {
    if (!item.fromEarth) {
      return `<div class="status-text"><p class="help">Its orbit comes close to Earth's. Seen from Earth, its path shows how it moves around us.</p></div><div class="status-jump"></div>`;
    }
    const t = state.time;
    const d = window.Sketch.distanceFromEarth(o, t);
    const list = approachesOf(o);
    const here = list.find((a) => Math.abs(a.jd - t) < 0.5);
    // Short lines on screen; the reason behind "approximate" or "off" is one click away, under "Why?".
    const why = (text) => `<details class="why" data-why ${state.whyOpen ? 'open' : ''}><summary>Why?</summary><p>${esc(text)}</p></details>`;
    const PULL = "The sketch draws a simple orbit around the Sun, without the pull of Earth and the other planets.";
    let html;
    if (state.playing) {
      // Same rule as the date: show the distance only when it changes slowly enough to read.
      html = Math.abs(state.rate) > 1
        ? '<p class="help">Pause to see how far it is from Earth.</p>'
        : `<p class="help">${esc(fmtDist(d))} from Earth.</p>`;
    } else if (here) {
      const u = passRange(here);
      html = `<p class="help">Closest pass${u.days ? `, give or take ${u.days} ${u.days === 1 ? 'day' : 'days'}` : ''}: ${esc(u.wide ? fmtDistRange(here.min, here.max) : fmtDist(here.dist))} from Earth.</p>`;
      // Say so when the sketch's orbit disagrees with JPL's full calculation.
      if (Math.abs(d - here.dist) > Math.max(0.01, 2 * ((here.max ?? here.dist) - (here.min ?? here.dist)))) {
        html += `<p class="help">The drawn path is off near this pass.</p>${why(`${PULL} JPL's figure includes that pull; the sketch puts it ${fmtDist(d)} away.`)}`;
      }
    } else if (d < 0.1) {
      html = `<p class="help">${esc(fmtDist(d))} from Earth on this date.</p>
        <p class="help"><span class="legend-solid"></span>Observed <span class="legend-dotted legend-gap"></span>Estimated. Both approximate.</p>${why(`${PULL} Near Earth, that makes the path approximate. Solid is when telescopes saw it; dotted is before or after.`)}`;
    } else {
      html = `<p class="help">${esc(fmtDist(d))} from Earth on this date, so its path is a wide loop.</p>`;
    }
    if (!state.playing) html += bandLine(o);
    html = `<div class="status-text">${html}</div><div class="status-jump">`;
    // A way to a close pass: the next one after this date, or the last one if none is left.
    const next = list.find((a) => a.jd > t + 0.5) || null;
    const pass = next || list.filter((a) => a.jd < t - 0.5).pop() || null;
    if (pass) {
      const word = next ? 'next' : 'last';
      if (pass.jd < JD_MIN || pass.jd > JD_MAX) {
        html += `<p class="help">${word === 'next' ? 'Next' : 'Last'} close pass: ${esc(fmtDay(pass.jd))}, outside the years this sketch shows (1800–2050).</p>`;
      } else {
        html += `<button type="button" class="button" data-action="jump" data-jd="${pass.jd}">Go to its ${word} close pass, ${passRange(pass).days ? 'around ' : ''}${esc(fmtDay(pass.jd))}</button>`;
      }
    } else if (!o.approaches) {
      html += '<p class="help">No close approaches loaded for it.</p>';
    }
    return `${html}</div>`;
  }

  // The object card: identity, the key facts in one column with icons, actions, view options, link.
  function detailHtml(o) {
    const size = sizeLong(o);
    // Follow the sort the user picked; with a size or name sort, follow the focus.
    const planet = nearPlanet();
    const nearest = nearestLine(o, planet);
    const added = isAdded(o);
    const item = state.added.find((x) => x.obj.id === o.id);
    const sub = o.fullName !== o.display && o.fullName !== `(${o.display})` ? o.fullName : '';
    const jpl = `https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(o.id)}`;

    const pathSection = added && passesNearEarth(o) ? `
      <div class="toggle-field">
        <h4 class="card-section">In the view</h4>
        <label class="checkbox-field">
          <input type="checkbox" class="check" data-action="from-earth" ${item.fromEarth ? 'checked' : ''} aria-describedby="path-status">
          <span>Show its path as seen from Earth</span>
        </label>
        ${item.fromEarth ? `
          <label class="path-length">Path length
            <select data-action="path-length">
              ${[[30, '1 month'], [365, '1 year'], [1826, '5 years']].map(([d, t]) => `<option value="${d}" ${d === item.pathDays ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </label>` : ''}
        <div id="path-status" class="path-status">${pathStatusHtml(o, item)}</div>
      </div>` : '';

    let buttons;
    if (!canAdd(o)) {
      buttons = `
        <p class="blocked">Can't be added yet: ${esc(o.display)} is passing through the Solar System and never comes back, so there's no orbit around the Sun to draw.</p>
        <button type="button" class="button block" disabled>Add to scene</button>`;
    } else if (added) {
      // Passing through: a way back to its visit when the current date is far from it.
      const visit = isPassing(o) && visitFar(o)
        ? `<button type="button" class="button block visit" data-action="jump" data-jd="${visitTime(o)}">Go to its visit, ${esc(fmtDay(visitTime(o)).replace(/^\d+ /, ''))}</button>`
        : '';
      buttons = `
        <div class="actions">
          <button type="button" class="button primary" data-action="fly">Fly to</button>
          <button type="button" class="button" data-action="remove">Remove</button>
        </div>${visit}`;
    } else if (isPassing(o)) {
      // No orbit to add: adding shows its path through the Solar System, and goes to when it visited.
      const when = fmtDay(visitTime(o)).replace(/^\d+ /, '');
      buttons = visitFar(o)
        ? `<p class="help action-help">It passed through once, in ${esc(when.slice(-4))}. This adds its path and moves time to ${esc(fmtDay(visitTime(o)))}, when it was closest to the Sun.</p>
           <button type="button" class="button primary block" data-action="add" data-jd="${visitTime(o)}">Show its path, ${esc(when)}</button>`
        : '<button type="button" class="button primary block" data-action="add">Show its path</button>';
    } else {
      buttons = '<button type="button" class="button primary block" data-action="add">Add to scene</button>';
    }
    const link = `<a class="jpl-link" href="${jpl}" target="_blank" rel="noopener">More in the JPL database<span class="visually-hidden"> (opens in a new tab)</span> ↗</a>`;
    // One level up: the results it came from, otherwise the added objects.
    const back = state.fromResults
      ? `<button type="button" class="text-button back" data-action="back">← ${state.ready
        ? esc(readyById(state.ready).head(state.results.length).replace(/^The /, ''))
        : `${state.results.length} ${state.results.length === 1 ? 'result' : 'results'} for “${esc(state.query)}”`}</button>`
      : homeLink();
    const title = `<h3 class="card-title" tabindex="-1">${esc(o.display)}</h3>`;

    const obs = observedParts(o);
    // A number stays on one line with its unit ("2.5 million km").
    const keep = (v) => esc(v).replace(/ (?=\S+$)/, '&nbsp;').replace(/ million/, '&nbsp;million');
    // Every fact reads the same way: a short label, then the data. Qualifiers like "estimated" go in
    // the label, so the data stays a plain value.
    const fact = (icon, label, value) => `
          <li class="fact">${FACT_ICONS[icon]}<span><span class="fact-label">${esc(label)}</span><strong class="fact-value">${keep(value)}</strong></span></li>`;
    const monthYear = (jd) => fmtDay(jd).replace(/^\d+ /, '');
    const c = nearest ? closeness(o, planet) : null;
    // One column, one fact per item, each with an icon to scan by. Facts with nothing to say
    // (an unknown size, no 3D model yet) are left out rather than shown empty.
    const facts = [
      o.D ? fact('size', 'Size', fmtLength(o.D))
        : size.text !== 'Unknown' ? fact('size', 'Size, estimated', size.text.replace(/^About /, '').replace(/ across$/, '')) : '',
      isPassing(o) ? fact('pass', 'Closest to the Sun', monthYear(visitTime(o)))
        : canAdd(o) ? fact('orbit', 'Around the Sun', o.per < 730 ? `${Math.round(o.per)} days` : fmtYears(o.per / 365.25))
        : '',
      c ? fact('close', `Closest to ${planet}'s orbit${c.exact ? '' : ', estimated'}`, c.exact ? fmtDist(c.au) : nearest.text.replace(/^About /, '')) : '',
      obs ? fact('observed', 'Observed', obs.days < 730 ? `${obs.text} (${obs.days} days)` : obs.text) : '',
      passFact(o, fact)
    ].join('');
    return `${back}
      <article class="card card-summary">
        ${title}
        <p class="card-type">${esc(typeLine(o))}</p>
        ${sub ? `<p class="card-sub">${esc(sub)}</p>` : ''}
        <ul class="fact-list">${facts}</ul>
        ${buttons}
        ${pathSection}
        <p class="card-link">${link}</p>
      </article>`;
  }

  // The next close pass after the current date, from JPL. When JPL can only say roughly when or how
  // close, the label says "uncertain" and the value gives the range, as "Size, estimated" does.
  function passFact(o, fact) {
    const p = approachesOf(o).find((a) => a.jd > state.time - 0.5);
    if (!p) return '';
    const u = passRange(p);
    const value = `${fmtDay(p.jd)}${plusDays(u.days)}, ${u.wide ? fmtDistRange(p.min, p.max) : fmtDist(p.dist)}`;
    return fact('pass', `Next close pass${u.uncertain ? ', uncertain' : ''}`, value);
  }

  function renderAdded() {
    const el = $('added-list');
    $('added-title').textContent = state.added.length ? `Added objects (${state.added.length})` : 'Added objects';
    // The list belongs to the panel's home view (no search, no card). While a card is open, its own
    // Fly to and Remove cover that object, so the same actions don't show twice; below a long list
    // of results it would be out of sight anyway. Empty, it stays out of the way.
    document.querySelector('.added').hidden = !state.added.length || state.phase !== 'idle';
    if (!state.added.length) {
      el.innerHTML = '';
      return;
    }
    // Unlike OpenSpace's shared Scene row (icons only), every control says what it does: these are used
    // now and then, so a word beats an icon you have to relearn. Remove sits apart, at the far end.
    el.innerHTML = state.added.map((x, i) => {
      const o = x.obj;
      const name = esc(o.display);
      const focused = state.focus === o.display;
      const notes = [groupPhrase(o)];
      if (x.fromEarth) notes.push('seen from Earth');
      if (focused) notes.push('in focus');
      if (!x.visible) notes.push('hidden');
      return `
        <div class="added-row${x.visible ? '' : ' is-hidden'}" role="group" aria-label="${name}">
          <button type="button" class="added-name" data-open="${i}">
            <strong>${name}</strong>
            <span>${esc(notes.join(' · '))}</span>
          </button>
          <div class="added-actions">
            <button type="button" class="row-button ${focused ? 'is-focused' : ''}" data-fly="${i}" aria-label="Fly to ${name}">
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4" stroke="currentColor" stroke-width="2"/></svg>
              Fly to
            </button>
            <label class="row-check">
              <input type="checkbox" class="check" data-visible="${i}" ${x.visible ? 'checked' : ''} aria-label="Show ${name}">
              Show
            </label>
            <button type="button" class="row-button danger" data-remove="${i}" aria-label="Remove ${name}">
              Remove
            </button>
          </div>
        </div>`;
    }).join('');
  }

  // ---------- Toasts and announcements ----------

  // Like OpenSpace's shared notifications (Mantine): bottom right, a × to close, gone after 6 s.
  function toast(text, actionLabel, action) {
    const box = $('toasts');
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = `<p>${esc(text)}</p>${actionLabel ? `<button type="button" class="text-button toast-action">${esc(actionLabel)}</button>` : ''}
      <button type="button" class="toast-close" aria-label="Close notification">&times;</button>`;
    const close = () => t.remove();
    if (actionLabel) t.querySelector('.toast-action').addEventListener('click', () => { action(); close(); });
    t.querySelector('.toast-close').addEventListener('click', close);
    box.appendChild(t);
    while (box.children.length > 3) box.firstChild.remove();
    // Paused while the pointer is on it (as Mantine does) and also while keyboard focus is (our
    // addition), so Undo can't vanish mid-reach.
    let timer = setTimeout(close, 6000);
    const hold = () => clearTimeout(timer);
    const resume = () => { clearTimeout(timer); timer = setTimeout(close, 6000); };
    t.addEventListener('mouseenter', hold);
    t.addEventListener('mouseleave', resume);
    t.addEventListener('focusin', hold);
    t.addEventListener('focusout', resume);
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
    if (d.ready) {
      runReady(d.ready);
    } else if (d.try) {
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
    } else if (d.action === 'home') {
      goHome();
    } else if (d.action === 'back') {
      backToResults();
    } else if (d.action === 'jump') {
      setTime(+d.jd);
      pause();
      // A close pass centres on the object; a visit from outside the Solar System shows its whole pass.
      if (state.detail) state.focus = isPassing(state.detail) ? 'Sun' : state.detail.display;
      render();
      moveCamera();
    } else if (d.action === 'add') {
      add(state.detail);
      if (d.jd) { // adding and going to its visit in one step
        setTime(+d.jd);
        pause();
        render();
        moveCamera();
      }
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
    restoreFocus(t, d);
  });

  // Rendering replaces the panel's HTML, which drops keyboard focus to the page. Put it back on the
  // same control, or the nearest sensible one (OpenSpace's open issue #3116 is the same problem).
  function restoreFocus(t, d) {
    if (document.body.contains(t) || (document.activeElement && document.activeElement !== document.body)) return;
    let sel = null;
    if (d.fly !== undefined) sel = `[data-fly="${d.fly}"]`;
    else if (d.visible !== undefined) sel = `[data-visible="${d.visible}"]`;
    else if (d.remove !== undefined) sel = state.added.length ? `[data-open="${Math.min(+d.remove, state.added.length - 1)}"]` : '#search';
    else if (d.action === 'remove') sel = '[data-action="add"]';
    else if (d.action === 'add') sel = '[data-action="fly"]';
    else if (d.action) sel = `[data-action="${d.action}"]`;
    const el = sel && document.querySelector(sel);
    if (el) el.focus();
  }

  // "Why?" under the path stays as the user left it when the status redraws ('toggle' doesn't bubble).
  document.querySelector('.panel').addEventListener('toggle', (e) => {
    if (e.target.matches('[data-why]')) state.whyOpen = e.target.open;
    if (e.target.matches('[data-why-band]')) state.bandWhyOpen = e.target.open;
  }, true);

  document.querySelector('.panel').addEventListener('change', (e) => {
    const act = e.target.dataset.action;
    if (act === 'from-earth' || act === 'path-length') {
      const item = state.added.find((x) => x.obj.id === state.detail.id);
      if (act === 'from-earth') item.fromEarth = e.target.checked;
      else item.pathDays = +e.target.value;
      item.visible = true;
      // Frame the path: focusing the object moves the camera to it, around Earth when the switch is on.
      state.focus = item.obj.display;
      render();
      moveCamera();
      const el = document.querySelector(`[data-action="${act}"]`);
      if (el) el.focus();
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

  function toggleTimePanel(open) {
    $('time-panel').hidden = !open;
    $('time-button').setAttribute('aria-expanded', String(open));
    if (open) $('time-play').focus();
    else $('time-button').focus();
  }
  $('time-button').addEventListener('click', () => toggleTimePanel($('time-panel').hidden));
  $('time-close').addEventListener('click', () => toggleTimePanel(false));
  $('time-panel').addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleTimePanel(false); });
  $('time-play').addEventListener('click', () => (state.playing ? pause() : play()));
  $('time-rate').addEventListener('change', (e) => { state.rate = +e.target.value; weekStart = state.time; updateTimeUI(); updatePathStatus(); });
  $('time-date').addEventListener('change', (e) => {
    if (!e.target.value) return;
    const [y, m, d] = e.target.value.split('-').map(Number);
    pause();
    jumpTo(dateToJd(new Date(Date.UTC(y, m - 1, d, 12))));
  });
  $('time-today').addEventListener('click', () => { pause(); jumpTo(window.Sketch.NOW_JD); });

  $('proto-focus').addEventListener('change', (e) => setFocus(e.target.value));


  $('reset').addEventListener('click', () => {
    Object.assign(state, {
      phase: 'idle', query: '', scope: null, ready: null, pickedScope: null, allResults: [], results: [], partial: false, sort: null,
      explain: false, detail: null, added: [], focus: 'Sun', token: state.token + 1,
      time: window.Sketch.NOW_JD
    });
    pause();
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
