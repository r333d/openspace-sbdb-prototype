#!/bin/bash
# Save the real JPL answers the prototype replays, then rebuild data/fixtures.js.
# One request at a time, with pauses: JPL answers 503 to bursts. Run from the repository root:
#
#     bash tools/fetch-data.sh
#
# Uses the system curl (/usr/bin/curl); some other installs fail on JPL's certificate.
set -u
C=/usr/bin/curl
D=data
mkdir -p "$D/query" "$D/lookup"

get() { # get <file> <curl args…>: retry a few times on failure
  local out=$1; shift
  for attempt in 1 2 3 4; do
    if $C -s -f --max-time 60 -G "$@" -o "$out.tmp" && python3 -c "import json,sys; json.load(open(sys.argv[1]))" "$out.tmp" 2>/dev/null; then
      mv "$out.tmp" "$out"; echo "ok   $out"; sleep 1; return 0
    fi
    sleep $((attempt * 3))
  done
  rm -f "$out.tmp"; echo "FAIL $out"; return 1
}

# Names containing the text: the "search" answers. moid/moid_jup give closeness to Earth's and
# Jupiter's orbits; first_obs/last_obs say when telescopes saw the object.
F='full_name,pdes,name,prefix,class,diameter,H,neo,pha,kind,e,a,q,i,om,w,ma,epoch,per,moid,moid_jup,first_obs,last_obs,condition_code'
for t in QQ8 RH120 CD3 PT5 Bennu Apophis Eros Halley Oumuamua; do
  get "$D/query/$(echo $t | tr A-Z a-z).json" 'https://ssd-api.jpl.nasa.gov/sbdb_query.api' \
    --data-urlencode "fields=$F" --data-urlencode "sb-cdata={\"AND\":[\"full_name|RE|.*$t.*\"]}"
done

# Exact lookups: the card's details, with close approaches (ca-data) for the "next close pass".
for s in "2026 QQ8" "2006 RH120" "2020 CD3" "2024 PT5" "Bennu" "Apophis" "Eros" "1P" "1I" "QQ8" "RH120" "xyz123"; do
  f=$(echo "$s" | tr A-Z a-z | tr ' ' '-')
  get "$D/lookup/$f.json" 'https://ssd-api.jpl.nasa.gov/sbdb.api' \
    --data-urlencode "sstr=$s" --data-urlencode "phys-par=1" --data-urlencode "ca-data=1"
done

# Every object with a name (about 30,000), so ordinary names like Vesta can be searched.
N='pdes,name,full_name,prefix,kind,class,diameter,H,neo,pha,a,e,i,om,w,ma,epoch,per,moid,moid_jup,first_obs,last_obs'
get "$D/named-raw.json" 'https://ssd-api.jpl.nasa.gov/sbdb_query.api' \
  --data-urlencode "fields=$N" --data-urlencode 'sb-cdata={"AND":["name|DF"]}'

python3 tools/build-fixtures.py
python3 tools/build-named.py
