// Compare orbits.js's moid() with JPL's own MOID values for Earth and Jupiter, on every saved object.
// Run from the repository root: node tools/check-moid.js
const fs = require('fs');
const path = require('path');
const { moid } = require('../orbits.js');

const src = fs.readFileSync(path.join(__dirname, '..', 'data', 'fixtures.js'), 'utf8');
const F = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));

const seen = new Map();
for (const rows of Object.values(F.searches)) for (const o of rows) seen.set(o.id, o);
for (const o of Object.values(F.lookups)) seen.set(o.id, o);

const AU_KM = 149.6e6;
const t0 = Date.now();
for (const [planet, field] of [['Earth', 'moid'], ['Jupiter', 'moidJup']]) {
  const errs = [];
  let worst = null;
  for (const o of seen.values()) {
    if (o[field] == null) continue;
    const m = moid(o, planet);
    if (m == null) continue;
    // JPL rounds to three significant figures, so compare relative to its value.
    const err = Math.abs(m - o[field]) / Math.max(o[field], 1e-4);
    errs.push(err);
    if (!worst || err > worst.err) worst = { err, name: o.display, jpl: o[field], ours: m };
  }
  errs.sort((a, b) => a - b);
  const pct = (p) => errs[Math.floor(p * (errs.length - 1))];
  const within = errs.filter((e) => e <= 0.006).length;
  console.log(`${planet}: ${errs.length} objects; difference median ${(pct(0.5) * 100).toFixed(2)}%, ` +
    `95% ${(pct(0.95) * 100).toFixed(2)}%, within JPL's rounding (0.6%) ${within}; ` +
    `worst ${(worst.err * 100).toFixed(1)}% (${worst.name}: JPL ${worst.jpl} AU, ours ${worst.ours.toFixed(5)} AU)`);
}
console.log(`${seen.size} objects, ${Date.now() - t0} ms`);
