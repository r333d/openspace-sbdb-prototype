// How close an object's orbit comes to a planet's orbit (the MOID), worked out from orbital elements.
// JPL's database gives this only for Earth and Jupiter, so the panel computes it for the other planets.
// Checked against JPL's own values for Earth and Jupiter: see tools/check-moid.js.
(function (root) {
  const RAD = Math.PI / 180;

  // Planet orbits for J2000 (JPL, "Keplerian elements for approximate positions of the major planets").
  // a in AU; e; i, node (Ω) and perihelion argument (ω = ϖ − Ω) in degrees.
  const PLANET_ORBITS = {
    Mercury: { a: 0.38709927, e: 0.20563593, i: 7.00497902, om: 48.33076593, w: 77.45779628 - 48.33076593 },
    Venus: { a: 0.72333566, e: 0.00677672, i: 3.39467605, om: 76.67984255, w: 131.60246718 - 76.67984255 },
    Earth: { a: 1.00000261, e: 0.01671123, i: 0, om: 0, w: 102.93768193 },
    Mars: { a: 1.52371034, e: 0.0933941, i: 1.84969142, om: 49.55953891, w: -23.94362959 - 49.55953891 },
    Jupiter: { a: 5.202887, e: 0.04838624, i: 1.30439695, om: 100.47390909, w: 14.72847983 - 100.47390909 }
  };

  // A function from eccentric anomaly E to a point [x, y, z] in AU, ecliptic coordinates.
  function orbitPoint(o) {
    const i = o.i * RAD, om = o.om * RAD, w = o.w * RAD;
    const ci = Math.cos(i), si = Math.sin(i), co = Math.cos(om), so = Math.sin(om), cw = Math.cos(w), sw = Math.sin(w);
    const px = [co * cw - so * sw * ci, so * cw + co * sw * ci, sw * si];
    const py = [-co * sw - so * cw * ci, -so * sw + co * cw * ci, cw * si];
    const b = o.a * Math.sqrt(1 - o.e * o.e);
    return (E) => {
      const x = o.a * (Math.cos(E) - o.e);
      const y = b * Math.sin(E);
      return [px[0] * x + py[0] * y, px[1] * x + py[1] * y, px[2] * x + py[2] * y];
    };
  }

  const d2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

  const planetCache = {};
  function planetSamples(name, n) {
    const key = name + n;
    if (!planetCache[key]) {
      const f = orbitPoint(PLANET_ORBITS[name]);
      planetCache[key] = { f, pts: Array.from({ length: n }, (_, k) => f((2 * Math.PI * k) / n)) };
    }
    return planetCache[key];
  }

  // Coarse grid over both orbits, then refine the best few starting points.
  function moid(obj, planetName) {
    if (!obj || obj.a == null || obj.e == null || obj.e >= 1 || obj.a <= 0) return null;
    if ([obj.i, obj.om, obj.w].some((v) => v == null)) return null;
    const N = 180;
    const P = planetSamples(planetName, N);
    const f = orbitPoint(obj);
    const step0 = (2 * Math.PI) / N;

    // For each sample on the object's orbit, the nearest planet sample.
    const rows = [];
    for (let k = 0; k < N; k++) {
      const E1 = k * step0;
      const p = f(E1);
      let best = Infinity, bj = 0;
      for (let j = 0; j < N; j++) {
        const d = d2(p, P.pts[j]);
        if (d < best) { best = d; bj = j; }
      }
      rows.push({ E1, E2: bj * step0, d: best });
    }
    // Local minima along the object's orbit (usually one or two, near the nodes).
    const starts = rows.filter((r, k) => r.d <= rows[(k + N - 1) % N].d && r.d <= rows[(k + 1) % N].d)
      .sort((a, b) => a.d - b.d).slice(0, 4);

    let result = Infinity;
    for (const s of starts) {
      let E1 = s.E1, E2 = s.E2, d = s.d, h = step0;
      while (h > 1e-7) {
        let moved = false;
        for (const [a, b] of [[h, 0], [-h, 0], [0, h], [0, -h], [h, h], [-h, -h], [h, -h], [-h, h]]) {
          const dd = d2(f(E1 + a), P.f(E2 + b));
          if (dd < d) { d = dd; E1 += a; E2 += b; moved = true; break; }
        }
        if (!moved) h /= 2;
      }
      result = Math.min(result, d);
    }
    return Math.sqrt(result);
  }

  const api = { moid, PLANETS: Object.keys(PLANET_ORBITS) };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Moid = api;
})(typeof window !== 'undefined' ? window : globalThis);
