// Orbit maths for the prototype, from orbital elements (two bodies only: no pull from the planets).
// - moid(): how close an object's orbit comes to a planet's orbit. JPL's database gives this only
//   for Earth and Jupiter, so the panel computes it for the others. Checked against JPL's own values
//   for Earth and Jupiter: see tools/check-moid.js.
// - position() and planetPosition(): where an object or planet is on a given date, so the sketch
//   can draw an object's path as seen from Earth.
(function (root) {
  const RAD = Math.PI / 180;

  const J2000 = 2451545.0;

  // Planet orbits for J2000 (JPL, "Keplerian elements for approximate positions of the major planets").
  // a in AU; e; i, node (Ω) and perihelion argument (ω = ϖ − Ω) in degrees;
  // L: mean longitude at J2000 and Ldot: its change per century, in degrees.
  const PLANET_ORBITS = {
    Mercury: { a: 0.38709927, e: 0.20563593, i: 7.00497902, om: 48.33076593, w: 77.45779628 - 48.33076593, L: 252.2503235, Ldot: 149472.67411175 },
    Venus: { a: 0.72333566, e: 0.00677672, i: 3.39467605, om: 76.67984255, w: 131.60246718 - 76.67984255, L: 181.9790995, Ldot: 58517.81538729 },
    Earth: { a: 1.00000261, e: 0.01671123, i: 0, om: 0, w: 102.93768193, L: 100.46457166, Ldot: 35999.37244981 },
    Mars: { a: 1.52371034, e: 0.0933941, i: 1.84969142, om: 49.55953891, w: -23.94362959 - 49.55953891, L: -4.55343205, Ldot: 19140.30268499 },
    Jupiter: { a: 5.202887, e: 0.04838624, i: 1.30439695, om: 100.47390909, w: 14.72847983 - 100.47390909, L: 34.39644051, Ldot: 3034.74612775 }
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

  function solveKepler(M, e) {
    let E = e < 0.8 ? M : Math.PI;
    for (let k = 0; k < 50; k++) {
      const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
      E -= d;
      if (Math.abs(d) < 1e-12) break;
    }
    return E;
  }

  // Mean motion in degrees per day, from the size of the orbit (Gauss's constant, in degrees).
  const meanMotion = (a) => 0.9856076686 / Math.pow(Math.abs(a), 1.5);
  const passingThrough = (o) => o.e > 1 && o.a < 0;

  // For an object passing through (a hyperbola): position for hyperbolic anomaly H.
  function hyperbolaPoint(o) {
    const i = o.i * RAD, om = o.om * RAD, w = o.w * RAD;
    const ci = Math.cos(i), si = Math.sin(i), co = Math.cos(om), so = Math.sin(om), cw = Math.cos(w), sw = Math.sin(w);
    const px = [co * cw - so * sw * ci, so * cw + co * sw * ci, sw * si];
    const py = [-co * sw - so * cw * ci, -so * sw + co * cw * ci, cw * si];
    const A = Math.abs(o.a), b = A * Math.sqrt(o.e * o.e - 1);
    return (H) => {
      const x = A * (o.e - Math.cosh(H));
      const y = b * Math.sinh(H);
      return [px[0] * x + py[0] * y, px[1] * x + py[1] * y, px[2] * x + py[2] * y];
    };
  }

  function solveHyperbolic(M, e) {
    let H = Math.asinh(M / e);
    for (let k = 0; k < 60; k++) {
      const d = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1);
      H -= d;
      if (Math.abs(d) < 1e-12) break;
    }
    return H;
  }

  // When an object is closest to the Sun: for one passing through, its only time.
  function perihelionTime(o) {
    return o.epoch - o.ma / meanMotion(o.a);
  }

  // Where an object is on a Julian date: [x, y, z] in AU, ecliptic coordinates.
  const fnCache = new WeakMap();
  function position(o, jd) {
    if (passingThrough(o)) {
      if (!fnCache.has(o)) fnCache.set(o, hyperbolaPoint(o));
      const M = (o.ma + meanMotion(o.a) * (jd - o.epoch)) * RAD;
      return fnCache.get(o)(solveHyperbolic(M, o.e));
    }
    if (!fnCache.has(o)) fnCache.set(o, orbitPoint(o));
    const M = (o.ma + (360 / o.per) * (jd - o.epoch)) * RAD;
    return fnCache.get(o)(solveKepler(((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), o.e));
  }

  function planetPosition(name, jd) {
    const p = PLANET_ORBITS[name];
    const M = (p.L + (p.Ldot * (jd - J2000)) / 36525 - p.w - p.om) * RAD;
    return planetSamples(name, 1).f(solveKepler(((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), p.e));
  }

  // Points along a planet's orbit, for drawing it.
  function planetOrbit(name, n = 180) {
    return planetSamples(name, n).pts;
  }

  // An object's path relative to a planet, from jd0 to jd1: [x, y, z] in AU, planet at the origin.
  function relativePath(o, name, jd0, jd1, n = 400) {
    const out = [];
    for (let k = 0; k <= n; k++) {
      const jd = jd0 + ((jd1 - jd0) * k) / n;
      const a = position(o, jd), b = planetPosition(name, jd);
      out.push([a[0] - b[0], a[1] - b[1], a[2] - b[2]]);
    }
    return out;
  }

  // One full orbit ending at a date, for drawing the trail: [[x, y, z, jd], …], oldest first.
  // Points are spread evenly around the ellipse, not evenly in time: an object moves fastest near
  // the Sun, so even times leave too few points there and a comet's path gets corners. Stretched
  // orbits get more points, because their tips are sharper.
  function orbitTrail(o, jd) {
    const f = orbitPoint(o);
    const n = Math.round(Math.min(2000, Math.max(240, 120 / Math.sqrt(1 - o.e * o.e))));
    const M1 = (o.ma + (360 / o.per) * (jd - o.epoch)) * RAD;
    const turn = 2 * Math.PI;
    const M = ((M1 % turn) + turn) % turn;
    const E1 = solveKepler(M, o.e);
    return Array.from({ length: n + 1 }, (_, k) => {
      const E = E1 - turn * (1 - k / n);
      const p = f(E);
      return [p[0], p[1], p[2], jd - (o.per * (M - (E - o.e * Math.sin(E)))) / turn];
    });
  }

  const api = { moid, position, orbitTrail, planetPosition, planetOrbit, relativePath, passingThrough, perihelionTime, PLANETS: Object.keys(PLANET_ORBITS) };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Orbits = api;
})(typeof window !== 'undefined' ? window : globalThis);
