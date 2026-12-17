"""Turn the saved JPL answers in data/lookup and data/query into data/fixtures.js.

The prototype can't call JPL from the browser (the API sends no CORS header),
so it replays these real answers instead. Run from the repository root:

    python3 tools/build-fixtures.py
"""
import glob
import json
import os
from datetime import datetime, timezone

TODAY_JD = 2461381.0  # 6 Dec 2026, 12:00 UTC: the prototype's today (sketch.js NOW_JD)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def jd(text, fmt):
    """'2026-08-19' or '2028-Jan-05 12:30' -> Julian date."""
    if not text:
        return None
    try:
        t = datetime.strptime(text.strip(), fmt).replace(tzinfo=timezone.utc)
    except ValueError:
        return None
    return round(t.timestamp() / 86400 + 2440587.5, 4)


GAUSS_K = 0.01720209895  # AU^1.5 per day


def spread(d, n=100, seed=1):
    """Possible orbits for an object JPL is unsure about: n samples from its covariance (sbdb.api
    cov=mat), each as [a, e, i, om, w, ma, per] at the covariance's epoch, plus the orbit they're
    spread around. The sketch draws each one's offset from that orbit, added to the drawn path."""
    import numpy as np
    c = d['orbit'].get('covariance')
    if not c or 'elements' not in c:
        return None
    names = {'node': 'om', 'peri': 'w'}
    labels = [names.get(x, x) for x in c['labels']]
    keep = [k for k, x in enumerate(labels) if x in ('e', 'q', 'tp', 'om', 'w', 'i')]
    if len(keep) != 6:
        return None
    el = {x['name']: float(x['value']) for x in c['elements']}
    mean = np.array([el[labels[k]] for k in keep])
    cov = np.array(c['data'], dtype=float)[np.ix_(keep, keep)]
    rng = np.random.default_rng(seed)
    samples = rng.multivariate_normal(mean, cov, size=n)
    epoch = float(c['epoch'])

    def kepler(v):
        x = dict(zip([labels[k] for k in keep], v))
        a = x['q'] / (1 - x['e'])
        per = 2 * np.pi / GAUSS_K * a ** 1.5
        ma = (360 / per * (epoch - x['tp'])) % 360
        return [float('%.10g' % y) for y in (a, x['e'], x['i'], x['om'], x['w'], ma, per)]

    return {'epoch': epoch, 'nominal': kepler(mean), 'variants': [kepler(v) for v in samples]}


def sigma_minutes(text):
    """cad.api's t_sigma_f, JPL's 3-sigma uncertainty in the time: '00:04', '< 00:01', '7_17:14'
    (days_hours:minutes) -> minutes."""
    if not text:
        return None
    t = text.replace('<', '').strip()
    days, _, hm = t.rpartition('_')
    h, m = hm.split(':')
    return (int(days) if days else 0) * 1440 + int(h) * 60 + int(m)


def approaches(d):
    """Close approaches to Earth, from sbdb.api's ca_data: date, distance and its range (AU)."""
    out = []
    for c in d.get('ca_data', []):
        if c.get('body') != 'Earth':
            continue
        out.append({'jd': jd(c['cd'], '%Y-%b-%d %H:%M'), 'dist': num(c['dist']),
                    'min': num(c.get('dist_min')), 'max': num(c.get('dist_max')),
                    'sigmaMin': num(c.get('sigma_t'))})
    return out


def display_name(full_name, name, pdes, prefix):
    """'101955 Bennu (1999 RQ36)' -> 'Bennu'; '(2026 QQ8)' -> '2026 QQ8'; comets keep 1P/Halley."""
    full_name = (full_name or '').strip()
    if prefix:  # comets
        return full_name.split(' (')[0] if '/' in full_name else full_name
    if name:
        return name
    # Numbered but unnamed: "22658 (1998 QQ8)" -> "1998 QQ8", which is what people search for.
    if '(' in full_name and full_name.endswith(')'):
        return full_name[full_name.index('(') + 1:-1].split(' = ')[0]
    return pdes


def from_query_row(fields, row):
    r = dict(zip(fields, row))
    return {
        'id': r['pdes'],
        'display': display_name(r['full_name'], r['name'], r['pdes'], r['prefix']),
        'fullName': r['full_name'].strip(),
        'kind': 'comet' if (r['kind'] or '').startswith('c') else 'asteroid',
        'cls': r['class'],
        'neo': r['neo'] == 'Y',
        'pha': r['pha'] == 'Y',
        'H': num(r['H']),
        'D': num(r['diameter']),
        'a': num(r['a']), 'e': num(r['e']), 'i': num(r['i']),
        'om': num(r['om']), 'w': num(r['w']), 'ma': num(r['ma']),
        'epoch': num(r['epoch']), 'per': num(r['per']),
        'moid': num(r.get('moid')), 'moidJup': num(r.get('moid_jup')),
        'firstObs': jd(r.get('first_obs'), '%Y-%m-%d'), 'lastObs': jd(r.get('last_obs'), '%Y-%m-%d'),
        **({'tp': num(r['tp'])} if r.get('tp') else {}),
    }


def from_lookup(d):
    o = d['object']
    pp = {p['name']: p['value'] for p in d.get('phys_par', [])}
    el = {e['name']: e['value'] for e in d['orbit']['elements']}
    full = o['fullname'].strip()
    prefix = o.get('prefix')
    name = None
    if not prefix and ' ' in full and not full.startswith('('):
        # "101955 Bennu (1999 RQ36)" -> "Bennu"; "'Oumuamua (A/2017 U1)" -> "'Oumuamua"
        head = full.split(' (')[0]
        parts = head.split(' ', 1)
        name = parts[1] if parts[0].isdigit() and len(parts) > 1 else head
    elif not prefix and not full.startswith('('):
        name = full.split(' (')[0]
    return {
        'id': o['des'],
        'display': display_name(full, name, o['des'], prefix),
        'fullName': full,
        'kind': 'comet' if o['kind'].startswith('c') else 'asteroid',
        'cls': o['orbit_class']['code'],
        'neo': bool(o.get('neo')),
        'pha': bool(o.get('pha')),
        'H': num(pp.get('H')),
        'D': num(pp.get('diameter')),
        'a': num(el.get('a')), 'e': num(el.get('e')), 'i': num(el.get('i')),
        'om': num(el.get('om')), 'w': num(el.get('w')), 'ma': num(el.get('ma')),
        'epoch': num(d['orbit'].get('epoch')), 'per': num(el.get('per')),
        'moid': num(d['orbit'].get('moid')), 'moidJup': num(d['orbit'].get('moid_jup')),
        'firstObs': jd(d['orbit'].get('first_obs'), '%Y-%m-%d'),
        'lastObs': jd(d['orbit'].get('last_obs'), '%Y-%m-%d'),
        'approaches': approaches(d) if 'ca_data' in d else None,
    }


def main():
    lookups = {}
    for f in sorted(glob.glob(os.path.join(DATA, 'lookup', '*.json'))):
        d = json.load(open(f))
        if 'object' in d:
            obj = from_lookup(d)
            lookups[obj['id'].lower()] = obj

    # Exact searches JPL resolves to one object (checked against the live API, Dec 2026).
    # Anything else falls through to the slower "names containing…" search.
    aliases = {
        '2026 qq8': '2026 qq8', '2026qq8': '2026 qq8',
        '2006 rh120': '2006 rh120', '2020 cd3': '2020 cd3', '2024 pt5': '2024 pt5',
        'bennu': '101955', '101955': '101955', '101955 bennu': '101955',
        'eros': '433', '433': '433', '433 eros': '433',
        'apophis': '99942', '99942': '99942', '99942 apophis': '99942',
        "'oumuamua": '2017 u1', '1i': '2017 u1', 'a/2017 u1': '2017 u1',
        '1p': '1p',
    }
    aliases = {k: v for k, v in aliases.items() if v in lookups}

    searches = {}
    for f in sorted(glob.glob(os.path.join(DATA, 'query', '*.json'))):
        d = json.load(open(f))
        term = os.path.splitext(os.path.basename(f))[0]
        searches[term] = [from_query_row(d['fields'], row) for row in d['data']]
    # Close approaches come only with an exact lookup; share them with the same object in search results.
    for rows in searches.values():
        for row in rows:
            if row['id'].lower() in lookups:
                row['approaches'] = lookups[row['id'].lower()]['approaches']

    # Ready-made searches (tools/fetch-ready.sh): JPL's answers as of 6 Dec 2026, the prototype's today.
    ready = {}
    for f in sorted(glob.glob(os.path.join(DATA, 'ready', '*.json'))):
        term = os.path.splitext(os.path.basename(f))[0]
        if term == 'close-cad':
            continue
        d = json.load(open(f))
        rows = [from_query_row(d['fields'], row) for row in d['data']]
        # Only what JPL knew on the prototype's today: objects first seen later are left out.
        ready[term] = [o for o in rows if o['firstObs'] is None or o['firstObs'] <= TODAY_JD]
    # Each close pass from cad.api goes on its object, as the card's "next close pass".
    cad_path = os.path.join(DATA, 'ready', 'close-cad.json')
    if 'close' in ready and os.path.exists(cad_path):
        cad = json.load(open(cad_path))
        passes = {}
        for row in cad['data']:
            c = dict(zip(cad['fields'], row))
            passes.setdefault(c['des'], []).append({
                'jd': round(float(c['jd']), 4), 'dist': num(c['dist']),
                'min': num(c['dist_min']), 'max': num(c['dist_max']), 'sigmaMin': sigma_minutes(c['t_sigma_f'])})
        for o in ready['close']:
            o['approaches'] = passes.get(o['id'], [])
            cov_path = os.path.join(DATA, 'ready', 'cov', o['id'].replace(' ', '-') + '.json')
            if os.path.exists(cov_path):
                sp = spread(json.load(open(cov_path)))
                if sp:
                    o['spread'] = sp

    # Timings measured on 6 Dec 2026 (a name search limited to a group); group sizes on 15 Dec 2026.
    groups = [
        {'id': 'neo', 'label': 'Near-Earth objects', 'count': 43617, 'seconds': 0.9},
        {'id': 'comet', 'label': 'Comets', 'count': 4096, 'seconds': 0.7},
        {'id': 'trojan', 'label': 'Jupiter trojans', 'count': 16826, 'seconds': 0.8},
        {'id': 'all', 'label': 'Everything', 'count': 1604212, 'seconds': 12},
    ]

    out = {
        'groups': groups,
        'note': 'Real answers from the NASA/JPL Small-Body Database APIs, saved in Dec 2026.',
        'lookups': lookups,
        'aliases': aliases,
        'searches': searches,
        'ready': ready,
    }
    with open(os.path.join(DATA, 'fixtures.js'), 'w') as fh:
        fh.write('// Generated by tools/build-fixtures.py. Do not edit by hand.\n')
        fh.write('window.FIXTURES = ')
        json.dump(out, fh, separators=(',', ':'))
        fh.write(';\n')
    print('lookups', len(lookups), 'aliases', len(aliases),
          'searches', {k: len(v) for k, v in searches.items()},
          'ready', {k: len(v) for k, v in ready.items()})


if __name__ == '__main__':
    main()
