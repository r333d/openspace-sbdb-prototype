# Small-Body Database panel: a prototype for OpenSpace

A clickable design prototype for a panel that adds asteroids and comets from the NASA/JPL Small-Body Database to [OpenSpace](https://www.openspaceproject.com), for discussion in [OpenSpace#4325](https://github.com/OpenSpace/OpenSpace/issues/4325).

**[Open the prototype](https://r333d.github.io/openspace-sbdb-prototype/)**

It's a design sketch, not OpenSpace: the 3D view is a flat drawing seen from above, and searches replay real answers from JPL's APIs saved on 6 Dec 2026. A browser page can't call those APIs directly (they send no CORS header). The real panel would live in [OpenSpace-WebGui](https://github.com/OpenSpace/OpenSpace-WebGui) and search through OpenSpace.

## What to try

| Search | Shows |
|---|---|
| `2026 QQ8` | An exact match: straight to the object's card (JPL answers in about half a second). |
| `QQ8` | No single match, so a slower search of all names containing it: 180 objects, near-Earth objects and exact designations first. |
| `RH120` | The minimoon 2006 RH120 comes first, where JPL's own list puts it tenth. |
| `Halley` | Two objects share the name: the comet and an asteroid. |
| `'Oumuamua` | An object that can't be added: it has no orbit around the Sun. |
| `xyz123` | No match. |

"Search speed" at the top switches between JPL's real delays (about 9 s for a name search) and fast ones.

## Design decisions

- **Search on Enter, like the GeoLocation panel.** JPL's name searches take 7–12 seconds, too slow to search while typing.
- **Exact lookup first, then a broader search.** An exact designation or name answers in half a second; only when that fails does the panel search all names containing the text, and it says so while it waits.
- **A loading state that tells the truth.** What's happening, how long it can take, elapsed seconds, and Cancel. (GeoLocation shows "No results found" while it waits, which would look like a failure for JPL's longer searches.)
- **Near Earth first.** Results with the exact designation and near-Earth objects come before partial matches and main-belt objects, so the famous object isn't buried among namesakes.
- **Names people recognise.** "Bennu", "1998 QQ8", "1P/Halley", never internal identifiers. The full designation stays one line below.
- **A card before adding**, as Alexander suggested: name, type in plain words, size, orbit. Sizes estimated from brightness say so ("About 1.4–3.2 m, estimated from how bright it is"), because most small objects have no measured size. A "3D model" row leaves room for models from DAMIT later (OpenSpace#4296).
- **"Draw the orbit around"**, defaulting to the Sun, for the central-body option Alexander plans to add.
- **One row per added object**, standing for both scene nodes (position and trail), with remove, fly to, and show/hide.
- **Remove without a confirmation dialog, with Undo instead.** Adding back is one click, so a dialog calling it "irreversible" isn't needed. If the view was focused on the object, it moves to the Sun first, as the Exoplanets panel does.
- **After adding, show where the object is.** A label and marker in the view, and "Fly to" in the confirmation. Today the position node has nothing drawn on it.
- **Plain errors next to the search field**, with the next step, instead of developer messages in the log.

## Open questions

1. Can the search go through OpenSpace (Lua) for both APIs, the fast lookup and the slower Query API, with a way to cancel?
2. Should "Fly to" be available before adding, as in GeoLocation?
3. For objects close to Earth, like 2026 QQ8: a trail drawn around Earth from Keplerian elements may still mislead, because a minimoon's path around Earth is far from an ellipse. Is a path from JPL Horizons in scope later?
4. Where should added objects appear in the Scene panel? Today they go to "Solar System › SBDB"; "Small Bodies" may read better.

## Running it locally

It's a static page: serve the folder with any web server, for example `python3 -m http.server`, and open http://localhost:8000. `tools/build-fixtures.py` rebuilds `data/fixtures.js` from the saved JPL answers in `data/lookup` and `data/query`.

## Credits

Data: NASA/JPL Small-Body Database ([SBDB API](https://ssd-api.jpl.nasa.gov/doc/sbdb.html), [SBDB Query API](https://ssd-api.jpl.nasa.gov/doc/sbdb_query.html)). Look and feel follow the OpenSpace web GUI (Mantine's dark theme). Design by r333d, built with Claude.
