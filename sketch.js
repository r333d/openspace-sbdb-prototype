// A flat, top-down sketch standing in for OpenSpace's 3D view. It only exists to show
// what adding, hiding, focusing and removing would do; OpenSpace draws the real thing.
(function () {
  const DEG = Math.PI / 180;
  const NOW_JD = Date.UTC(2026, 11, 6, 12) / 86400000 + 2440587.5; // "today": when the data was saved
  let T = NOW_JD; // the simulation date being drawn, set from state.time
  const J2000 = 2451545.0;
  const TRAIL = '51, 204, 115'; // OpenSpace's default small-body trail colour (0.2, 0.8, 0.45)

  const O = window.Orbits;
  // Mercury to Jupiter use real orbits (orbits.js), so a path seen from Earth lines up with Earth.
  // The outer planets only set the scale, so circles are enough: mean longitude at J2000 (deg),
  // orbital radius (AU) and period (days).
  const PLANETS = [
    { name: 'Mercury', r: 0.387, L0: 252.25, P: 87.969, color: '#9a9a9a' },
    { name: 'Venus', r: 0.723, L0: 181.98, P: 224.701, color: '#d9c38c' },
    { name: 'Earth', r: 1.0, L0: 100.46, P: 365.256, color: '#4dabf7' },
    { name: 'Mars', r: 1.524, L0: 355.45, P: 686.98, color: '#e8590c' },
    { name: 'Jupiter', r: 5.203, L0: 34.4, P: 4332.59, color: '#d2a679' },
    { name: 'Saturn', r: 9.537, L0: 49.94, P: 10759.22, color: '#e6cf8b' },
    { name: 'Uranus', r: 19.19, L0: 313.23, P: 30688.5, color: '#99e9f2' },
    { name: 'Neptune', r: 30.07, L0: 304.88, P: 60182, color: '#748ffc' }
  ];

  const real = (p) => O.PLANETS.includes(p.name);

  // Seen from above: positions are projected onto the ecliptic plane.
  function planetXY(p) {
    if (real(p)) return O.planetPosition(p.name, T).slice(0, 2);
    const L = (p.L0 + (360 / p.P) * (T - J2000)) * DEG;
    return [p.r * Math.cos(L), p.r * Math.sin(L)];
  }

  const objectXY = (o, jd = T) => O.position(o, jd).slice(0, 2);
  const earthXY = () => planetXY(PLANETS[2]);

  // An object's path seen from Earth over the chosen length, Earth at the origin: [[x, y, z, jd], …].
  const pathCache = new WeakMap();
  function pathFromEarth(o, days) {
    const c = pathCache.get(o);
    if (c && c.T === T && c.days === days) return c.pts;
    const n = Math.round(Math.min(900, Math.max(120, days * 2)));
    const rel = O.relativePath(o, 'Earth', T - days, T, n);
    const pts = rel.map((q, k) => [q[0], q[1], q[2], T - days + (days * k) / n]);
    pathCache.set(o, { T, days, pts });
    return pts;
  }

  // Where an object could be, for objects JPL is unsure about (o.spread, from tools/build-fixtures.py):
  // 100 possible orbits that fit the observations, each used as its offset from the orbit they're
  // spread around, added to the path the sketch draws, so the bands stay centred on that path.
  // The possible orbits differ mostly along one direction (earlier or later along the orbit), so
  // they're put in order along it, at the close pass. The orbits between the 25th and 75th in that
  // order fill the darker band (a 50% chance the object is inside), and between the 5th and 95th the
  // lighter one (90%). The panel's legend gives these numbers.
  const BANDS = [[0.05, 0.95, 0.07], [0.25, 0.75, 0.1]]; // from, to (share of the orbits), opacity
  const spreadCache = new WeakMap();
  function spreadOrbits(o) {
    if (!o.spread) return null;
    if (!spreadCache.has(o)) {
      const S = o.spread;
      const el = (v) => ({ a: v[0], e: v[1], i: v[2], om: v[3], w: v[4], ma: v[5], per: v[6], epoch: S.epoch });
      const nominal = el(S.nominal);
      const variants = S.variants.map(el);
      // Order them along the direction they spread most, at the first close pass (or today).
      const ref = (o.approaches && o.approaches.length) ? o.approaches[0].jd : NOW_JD;
      const off = variants.map((v) => { const a = O.position(v, ref), b = O.position(nominal, ref); return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; });
      const mean = [0, 1, 2].map((j) => off.reduce((t, d) => t + d[j], 0) / off.length);
      const C = [0, 1, 2].map((r) => [0, 1, 2].map((c) => off.reduce((t, d) => t + (d[r] - mean[r]) * (d[c] - mean[c]), 0)));
      let axis = [1, 1, 1];
      for (let k = 0; k < 50; k++) { // power iteration: the direction of largest spread
        const n = [0, 1, 2].map((r) => C[r][0] * axis[0] + C[r][1] * axis[1] + C[r][2] * axis[2]);
        const len = Math.hypot(...n) || 1;
        axis = n.map((x) => x / len);
      }
      const along = (d) => d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2];
      const order = variants.map((v, k) => [along(off[k]), v]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
      spreadCache.set(o, { nominal, variants: order });
    }
    return spreadCache.get(o);
  }
  function offset(sp, v, jd) {
    const a = O.position(v, jd), b = O.position(sp.nominal, jd);
    return [a[0] - b[0], a[1] - b[1]];
  }
  function drawSpread(ctx, sp, base, toPx) {
    // base: [[x, y, jd], …] in AU, the drawn path. Each band is filled between two possible
    // orbits: along one, then back along the other.
    const n = sp.variants.length;
    const curve = (v) => base.map(([x, y, jd]) => { const d = offset(sp, v, jd); return toPx([x + d[0], y + d[1]]); });
    ctx.save();
    ctx.filter = 'blur(3px)'; // soft edges, like the faint lines before, without losing where each band ends
    for (const [from, to, alpha] of BANDS) {
      const lo = curve(sp.variants[Math.round(from * (n - 1))]);
      const hi = curve(sp.variants[Math.round(to * (n - 1))]);
      ctx.fillStyle = `rgba(${TRAIL},${alpha})`;
      ctx.beginPath();
      lo.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      for (let k = hi.length - 1; k >= 0; k--) ctx.lineTo(hi[k][0], hi[k][1]);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // How sure the path is at a date: 1 while telescopes saw the object, then fading with distance
  // from those dates (to a floor), because a simple orbit drifts from the real one.
  function certainty(o, jd) {
    if (o.firstObs == null || o.lastObs == null) return null; // unknown: drawn as before
    const outside = jd < o.firstObs ? o.firstObs - jd : jd > o.lastObs ? jd - o.lastObs : 0;
    return outside === 0 ? 1 : Math.max(0.45, 0.8 - outside / (5 * 365));
  }

  // A trail that fades behind the object, like OpenSpace's trails. pts: [[px, py, jd], …], oldest first.
  // Solid where the object was observed, dotted where its path is estimated.
  function drawTrail(ctx, o, pts, focused, floor = 0.15) {
    const n = pts.length - 1;
    const span = pts[n][2] - pts[0][2];
    let dash = 0; // keeps the dotted pattern continuous from segment to segment
    ctx.lineWidth = focused ? 2.5 : 1.8;
    for (let k = 1; k <= n; k++) {
      const age = (pts[n][2] - pts[k][2]) / span; // in time: 0 for the newest segment, 1 for the oldest
      const c = certainty(o, (pts[k - 1][2] + pts[k][2]) / 2);
      const alpha = ((0.95 - floor) * (1 - age) + floor) * (c === null ? 1 : c);
      ctx.strokeStyle = `rgba(${TRAIL},${alpha})`;
      ctx.setLineDash(c !== null && c < 1 ? [4, 4] : []);
      ctx.lineDashOffset = -dash;
      ctx.beginPath();
      ctx.moveTo(pts[k - 1][0], pts[k - 1][1]);
      ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.stroke();
      dash += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    }
    ctx.setLineDash([]);
  }

  // A path through the Solar System, for objects passing through once: two years either side of
  // its closest approach to the Sun. Brighter where it has been, fainter ahead of it.
  function drawPassage(ctx, o, pts, focused) {
    let dash = 0;
    ctx.lineWidth = focused ? 2.5 : 1.8;
    for (let k = 1; k < pts.length; k++) {
      const jd = (pts[k - 1][2] + pts[k][2]) / 2;
      const c = certainty(o, jd);
      const alpha = (jd <= T ? 0.9 : 0.45) * (c === null ? 1 : c);
      ctx.strokeStyle = `rgba(${TRAIL},${alpha})`;
      ctx.setLineDash(c !== null && c < 1 ? [4, 4] : []);
      ctx.lineDashOffset = -dash;
      ctx.beginPath();
      ctx.moveTo(pts[k - 1][0], pts[k - 1][1]);
      ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.stroke();
      dash += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    }
    ctx.setLineDash([]);
  }

  const AGO = { 30: 'A month ago', 365: 'A year ago', 1826: '5 years ago' };

  // Deterministic star field.
  const stars = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 260; k++) stars.push([rand(), rand(), rand() * 1.2 + 0.2, rand() * 0.6 + 0.2]);

  function draw(canvas, state) {
    T = state.time ?? NOW_JD;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    for (const [sx, sy, r, a] of stars) {
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      ctx.beginPath();
      ctx.arc(sx * w, sy * h, r, 0, 2 * Math.PI);
      ctx.fill();
    }

    // The camera: centre (AU) and half-height of the view (AU), set and animated by the app.
    const shown = state.added.filter((x) => x.visible);
    const view = state.view || { x: 0, y: 0, extent: overviewExtent(state) };
    const extent = view.extent;
    const scale = (Math.min(w, h) / 2 - 30) / extent;
    const cx = w / 2;
    const cy = h / 2 + 8;
    const toPx = ([x, y]) => [cx + (x - view.x) * scale, cy - (y - view.y) * scale];
    const sunPx = toPx([0, 0]);

    // Planet orbits and positions.
    const planetPx = {};
    for (const p of PLANETS) {
      if (p.r > (extent + Math.hypot(view.x, view.y)) * 1.6) continue;
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (real(p)) {
        O.planetOrbit(p.name).forEach((q, k) => { const [qx, qy] = toPx(q); k ? ctx.lineTo(qx, qy) : ctx.moveTo(qx, qy); });
        ctx.closePath();
      } else {
        ctx.arc(sunPx[0], sunPx[1], p.r * scale, 0, 2 * Math.PI);
      }
      ctx.stroke();
      const [px, py] = toPx(planetXY(p));
      planetPx[p.name] = [px, py];
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(px, py, p.name === 'Earth' ? 4 : 3, 0, 2 * Math.PI);
      ctx.fill();
      if (p.r * scale > 28) { // skip labels that would pile up near the Sun
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.font = '12px ' + getComputedStyle(document.body).fontFamily;
        ctx.fillText(p.name, px + 7, py + 4);
      }
    }

    // The Sun.
    const [scx, scy] = sunPx;
    const glow = ctx.createRadialGradient(scx, scy, 0, scx, scy, 16);
    glow.addColorStop(0, 'rgba(255,230,140,1)');
    glow.addColorStop(1, 'rgba(255,200,80,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(scx, scy, 16, 0, 2 * Math.PI);
    ctx.fill();

    // Added objects.
    for (const x of shown) {
      const o = x.obj;
      const focused = state.focus === x.obj.display;
      let pts;
      if (O.passingThrough(o)) {
        const tp = O.perihelionTime(o);
        const steps = 500;
        const path = Array.from({ length: steps + 1 }, (_, k) => {
          const jd = tp - 730 + (1460 * k) / steps;
          return toPx(objectXY(o, jd)).concat(jd);
        });
        drawPassage(ctx, o, path, focused);
        pts = [toPx(objectXY(o)).concat(T)]; // the marker: where it is on the current date
      } else if (x.fromEarth) {
        // Seen from Earth: its path over the chosen length, drawn around wherever Earth is now.
        const [ex, ey] = earthXY();
        const rel = pathFromEarth(o, x.pathDays);
        const sp = spreadOrbits(o);
        if (sp) drawSpread(ctx, sp, rel.map((q) => [ex + q[0], ey + q[1], q[3]]), toPx);
        pts = rel.map((q) => toPx([ex + q[0], ey + q[1]]).concat(q[3]));
      } else {
        // Around the Sun: one full orbit behind it. No band here: the possible orbits differ mostly
        // in when the object passes, not in their shape, so around the Sun they'd hide in the line.
        pts = O.orbitTrail(o, T).map((q) => toPx(q).concat(q[3]));
      }
      // The path seen from Earth fades less, so its whole loop reads, and says where it starts.
      if (!O.passingThrough(o)) drawTrail(ctx, o, pts, focused, x.fromEarth ? 0.45 : 0.15);
      const pos = pts[pts.length - 1];
      if (x.fromEarth) {
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = '11px ' + getComputedStyle(document.body).fontFamily;
        ctx.beginPath();
        ctx.arc(pts[0][0], pts[0][1], 2, 0, 2 * Math.PI);
        ctx.fill();
        ctx.fillText(AGO[x.pathDays] || '', pts[0][0] + 6, pts[0][1] + 4);
      }

      // Marker and label: what OpenSpace's Position node lacks today.
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(pos[0], pos[1], 3, 0, 2 * Math.PI);
      ctx.fill();
      if (focused) {
        ctx.strokeStyle = '#74c0fc';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(pos[0], pos[1], 9, 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.fillStyle = focused ? '#ffffff' : 'rgba(255,255,255,0.85)';
      ctx.font = (focused ? '600 ' : '') + '13px ' + getComputedStyle(document.body).fontFamily;
      const label = o.display;
      const lw = ctx.measureText(label).width;
      const lx = pos[0] + 10 + lw > w - 8 ? pos[0] - 10 - lw : pos[0] + 10;
      ctx.fillText(label, lx, pos[1] - 8);
    }

    // Scale note.
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = '12px ' + getComputedStyle(document.body).fontFamily;
    const au = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10].filter((v) => v <= extent / 2.5).pop() || 0.01;
    ctx.fillRect(w - 20 - au * scale, h - 22, au * scale, 2);
    ctx.fillText(`${au} AU`, w - 20 - au * scale, h - 28);
  }

  // How far out the overview should reach: at least Mars's orbit, more for visible far orbits.
  function overviewExtent(state) {
    let extent = 1.75;
    for (const x of state.added) {
      if (x.visible && !x.fromEarth && x.obj.per) extent = Math.max(extent, Math.min(x.obj.a * (1 + x.obj.e) * 1.08, 36));
    }
    return extent;
  }

  // Where to point the camera for a focus: the Sun, a planet, or an added object.
  function target(state) {
    T = state.time ?? NOW_JD;
    const f = state.focus;
    if (f === 'Sun') return { x: 0, y: 0, extent: overviewExtent(state) };
    const planet = PLANETS.find((p) => p.name === f);
    if (planet) {
      const [x, y] = planetXY(planet);
      return { x, y, extent: Math.max(0.4, planet.r * 0.4) };
    }
    const item = state.added.find((a) => a.obj.display === f);
    if (!item) return { x: 0, y: 0, extent: overviewExtent(state) };
    if (item.fromEarth) {
      // Centre on Earth and fit the whole path.
      const [x, y] = earthXY();
      const reach = Math.max(...pathFromEarth(item.obj, item.pathDays).map((q) => Math.hypot(q[0], q[1])));
      return { x, y, extent: Math.max(0.02, reach * 1.15) };
    }
    const [x, y] = objectXY(item.obj);
    return { x, y, extent: 0.3 };
  }

  // Distance from Earth on the current date (AU), for the card.
  function distanceFromEarth(o, jd) {
    const q = O.relativePath(o, 'Earth', jd, jd, 1)[0];
    return Math.hypot(q[0], q[1], q[2]);
  }

  window.Sketch = { draw, target, distanceFromEarth, NOW_JD, hasSpread: (o) => !!o.spread, BANDS };
})();
