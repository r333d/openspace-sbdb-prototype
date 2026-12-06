// A flat, top-down sketch standing in for OpenSpace's 3D view. It only exists to show
// what adding, hiding, focusing and removing would do; OpenSpace draws the real thing.
(function () {
  const DEG = Math.PI / 180;
  const NOW_JD = Date.UTC(2026, 11, 6, 12) / 86400000 + 2440587.5; // matches the toolbar date
  const J2000 = 2451545.0;
  const TRAIL = '51, 204, 115'; // OpenSpace's default small-body trail colour (0.2, 0.8, 0.45)

  // Mean longitude at J2000 (deg), orbital radius (AU) and period (days): circles are enough here.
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

  function planetXY(p) {
    const L = (p.L0 + (360 / p.P) * (NOW_JD - J2000)) * DEG;
    return [p.r * Math.cos(L), p.r * Math.sin(L)];
  }

  function solveKepler(M, e) {
    let E = e < 0.8 ? M : Math.PI;
    for (let k = 0; k < 30; k++) {
      const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
      E -= d;
      if (Math.abs(d) < 1e-10) break;
    }
    return E;
  }

  // Position in the ecliptic plane (AU) for eccentric anomaly E. Inclination is ignored:
  // this is a view from above, not a model.
  function ellipseXY(o, E) {
    const x = o.a * (Math.cos(E) - o.e);
    const y = o.a * Math.sqrt(1 - o.e * o.e) * Math.sin(E);
    const t = (o.om + o.w) * DEG;
    return [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)];
  }

  function currentE(o) {
    const n = 360 / o.per;
    let M = ((o.ma + n * (NOW_JD - o.epoch)) % 360 + 360) % 360;
    return solveKepler(M * DEG, o.e);
  }

  // Deterministic star field.
  const stars = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 260; k++) stars.push([rand(), rand(), rand() * 1.2 + 0.2, rand() * 0.6 + 0.2]);

  function draw(canvas, state) {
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
      ctx.arc(sunPx[0], sunPx[1], p.r * scale, 0, 2 * Math.PI);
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
    planetPx.Moon = planetPx.Earth;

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
      let pos;
      if (x.center === 'Sun') {
        const E0 = currentE(o);
        // Trail that fades behind the object, like OpenSpace's trails.
        const steps = 240;
        let prev = toPx(ellipseXY(o, E0));
        for (let k = 1; k <= steps; k++) {
          const E = E0 - (k / steps) * 2 * Math.PI;
          const cur = toPx(ellipseXY(o, E));
          const alpha = 0.95 * (1 - k / steps) + 0.08;
          ctx.strokeStyle = `rgba(${TRAIL},${alpha})`;
          ctx.lineWidth = focused ? 2.5 : 1.8;
          ctx.beginPath();
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(cur[0], cur[1]);
          ctx.stroke();
          prev = cur;
        }
        pos = toPx(ellipseXY(o, E0));
      } else {
        // Around a planet: the panel would pass the body to OpenSpace; the sketch only marks it.
        const [px, py] = planetPx[x.center] || sunPx;
        const r = 16;
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = `rgba(${TRAIL},0.9)`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.setLineDash([]);
        pos = [px + r * Math.cos(-0.8), py + r * Math.sin(-0.8)];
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
      const label = x.center === 'Sun' ? o.display : `${o.display} (around ${x.center})`;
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
      if (x.visible && x.center === 'Sun' && x.obj.per) extent = Math.max(extent, Math.min(x.obj.a * (1 + x.obj.e) * 1.08, 36));
    }
    return extent;
  }

  // Where to point the camera for a focus: the Sun, a planet, or an added object.
  function target(state) {
    const f = state.focus;
    if (f === 'Sun') return { x: 0, y: 0, extent: overviewExtent(state) };
    const planet = PLANETS.find((p) => p.name === f);
    if (planet) {
      const [x, y] = planetXY(planet);
      return { x, y, extent: Math.max(0.4, planet.r * 0.4) };
    }
    const item = state.added.find((a) => a.obj.display === f);
    if (!item) return { x: 0, y: 0, extent: overviewExtent(state) };
    if (item.center !== 'Sun') {
      const host = PLANETS.find((p) => p.name === (item.center === 'Moon' ? 'Earth' : item.center));
      const [x, y] = planetXY(host);
      return { x, y, extent: 0.08 };
    }
    const [x, y] = ellipseXY(item.obj, currentE(item.obj));
    return { x, y, extent: 0.3 };
  }

  window.Sketch = { draw, target };
})();
