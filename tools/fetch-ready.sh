#!/bin/bash
# Save JPL's answers to the ready-made searches, then rebuild data/fixtures.js.
# The searches are fixed; their answers change with the date. Here they're asked as if today were
# 6 Dec 2026, the prototype's "today", so they agree with everything else it shows.
# One request at a time, with pauses: JPL answers 503 to bursts. Run from the repository root:
#
#     bash tools/fetch-ready.sh
set -u
C=/usr/bin/curl
D=data/ready
mkdir -p "$D"

get() { # get <file> <url> <curl args…>: retry a few times on failure
  local out=$1; shift
  for attempt in 1 2 3 4; do
    if $C -s -f --max-time 90 -G "$@" -o "$out.tmp" && python3 -c "import json,sys; json.load(open(sys.argv[1]))" "$out.tmp" 2>/dev/null; then
      mv "$out.tmp" "$out"; echo "ok   $out"; sleep 1; return 0
    fi
    sleep $((attempt * 3))
  done
  rm -f "$out.tmp"; echo "FAIL $out"; return 1
}

Q='https://ssd-api.jpl.nasa.gov/sbdb_query.api'
F='full_name,pdes,name,prefix,class,diameter,H,neo,pha,kind,e,a,q,i,om,w,ma,epoch,per,tp,moid,moid_jup,first_obs,last_obs'

# Close passes to Earth in the next 60 days, within 0.05 AU (JPL's own limit for "close").
get "$D/close-cad.json" 'https://ssd-api.jpl.nasa.gov/cad.api' \
  --data-urlencode date-min=2026-12-06 --data-urlencode date-max=2027-02-04 --data-urlencode dist-max=0.05
# The same objects' orbits, so each can be added. The query can't list designations with spaces,
# so it asks for every near-Earth object whose orbit comes within 0.05 AU of Earth's (all close
# passes are among them), and keeps the ones in the list.
get "$D/close-all.json" "$Q" --data-urlencode "fields=$F" --data-urlencode sb-group=neo \
  --data-urlencode 'sb-cdata={"AND":["moid|LT|0.0501"]}'
python3 - "$D" <<'PY'
import json, sys
d = sys.argv[1]
want = {r[0] for r in json.load(open(f'{d}/close-cad.json'))['data']}
q = json.load(open(f'{d}/close-all.json'))
i = q['fields'].index('pdes')
q['data'] = [r for r in q['data'] if r[i] in want]
q['count'] = len(q['data'])
json.dump(q, open(f'{d}/close.json', 'w'))
print('close passes', len(want), 'orbits found', q['count'])
PY
rm -f "$D/close-all.json"

# Near-Earth objects first seen in the 30 days before today.
get "$D/new.json" "$Q" --data-urlencode "fields=$F" --data-urlencode sb-group=neo \
  --data-urlencode 'sb-cdata={"AND":["first_obs|RG|2026-11-06|2026-12-06"]}'

# Comets nearest the Sun within three months of today, coming no further in than 1.5 AU.
# tp is the date nearest the Sun, as a Julian date: 7 Sep 2026 to 6 Mar 2027.
get "$D/comets.json" "$Q" --data-urlencode "fields=$F" --data-urlencode sb-kind=c \
  --data-urlencode 'sb-cdata={"AND":["tp|RG|2461290.5|2461470.5","q|LT|1.5"]}'

# The largest measured asteroids, and the largest near-Earth ones.
get "$D/largest.json" "$Q" --data-urlencode "fields=$F" --data-urlencode sb-kind=a \
  --data-urlencode sort=-diameter --data-urlencode limit=25
get "$D/largest-neo.json" "$Q" --data-urlencode "fields=$F" --data-urlencode sb-kind=a \
  --data-urlencode sb-group=neo --data-urlencode sort=-diameter --data-urlencode limit=25

# For close passes JPL is unsure about (a wide distance range, or a date uncertain by a day or more),
# the orbit's uncertainty (covariance), so the sketch can draw where the object could be.
mkdir -p "$D/cov"
python3 - "$D" > "$D/cov/list.txt" <<'PY'
import json, sys
d = json.load(open(f'{sys.argv[1]}/close-cad.json'))
f = d['fields']
q = json.load(open(f'{sys.argv[1]}/close.json'))
known = {r[q['fields'].index('pdes')] for r in q['data']}
for r in d['data']:
    c = dict(zip(f, r))
    t = c['t_sigma_f'].replace('<', '').strip()
    days = int(t.split('_')[0]) if '_' in t else 0
    if c['des'] in known and (float(c['dist_max']) > 1.1 * float(c['dist_min']) or days >= 1):
        print(c['des'])
PY
while read -r des; do
  get "$D/cov/$(echo "$des" | tr ' ' '-').json" 'https://ssd-api.jpl.nasa.gov/sbdb.api' \
    --data-urlencode "sstr=$des" --data-urlencode cov=mat --data-urlencode full-prec=true
done < "$D/cov/list.txt"
rm -f "$D/cov/list.txt"

python3 tools/build-fixtures.py
