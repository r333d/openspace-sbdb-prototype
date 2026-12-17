# Small-Body Database panel: a prototype for OpenSpace

A clickable design prototype for a panel that adds asteroids and comets from the NASA/JPL Small-Body Database to [OpenSpace](https://www.openspaceproject.com), for discussion in [OpenSpace#4325](https://github.com/OpenSpace/OpenSpace/issues/4325).

**[Open the prototype](https://r333d.github.io/openspace-sbdb-prototype/)**

It's a design sketch, not OpenSpace: the 3D view is a flat drawing seen from above, and searches use real data from JPL's APIs, saved in December 2026. A browser page can't call those APIs directly (they send no CORS header). The prototype has every asteroid and comet with a name (28,990, such as Vesta or Hale-Bopp) and the answers to a few searches for unnamed ones. Results from any other search say that JPL would also look through the unnamed objects. Left out: 1,656 named comets that JPL lists without an orbit size, so there's nothing to draw. The real panel would live in [OpenSpace-WebGui](https://github.com/OpenSpace/OpenSpace-WebGui) and search through OpenSpace.

## What to try

The empty panel offers five ready-made searches (also in the search field's list when it's empty):

| Ready-made search | Shows |
|---|---|
| Close passes in the next 60 days | 51 objects passing within 7.5 million km of Earth, soonest first, each with its date and distance in Moon distances. Add one and turn on "Show its path as seen from Earth". |
| Near-Earth objects found in the last 30 days | 319 newly found objects, newest first. |
| Comets near the Sun | 4 comets nearest the Sun within three months. |
| Largest asteroids | Ceres, Varuna, Vesta, Pallas… by measured size. |
| Largest near-Earth asteroids | Ganymed, Don Quixote, Eros… |

Below them are examples, each showing something different:

| Example | Shows |
|---|---|
| `2026 QQ8` | An exact match: straight to the object's card (JPL answers in about half a second). After adding, its path seen from Earth loops around us. |
| `Apophis` | A famous close pass: add it, turn on "Show its path as seen from Earth", and jump to 13 Apr 2029. |
| `Bennu` | A well-measured asteroid: its size is measured, not estimated. |
| `Halley` | A comet. Near-Earth objects finds it; searching everything also finds an asteroid with the same name. |
| `'Oumuamua` | A visitor passing through: "Show its path, Sep 2017" adds its path and moves time to its visit. |
| `RH120` | Part of a name: the minimoon 2006 RH120 comes first, sorted by how close its orbit comes to Earth's. |

Two more to type, for reviewing the search itself (left out of the examples because they show the panel at work rather than what it's for):

| Type | Shows |
|---|---|
| `QQ8` | While you type, a list asks where to search. Near-Earth objects (about 1 s) finds 3; "Search everything" (10–15 s) finds 180. |
| `xyz123` | No match, and what the panel says then. |

"Focus" at the top stands for where the camera is in OpenSpace. Set it to Venus or Mars and results sort by closeness to that planet's orbit; at Jupiter, searches also start in Jupiter trojans. Click the empty search field to see your recent searches. "Search speed" switches between JPL's real delays and fast ones.

Click the date in the toolbar to open a Time panel like OpenSpace's: play forwards or backwards, or go to a date. Add 2026 QQ8, turn on "Show its path as seen from Earth", then "Go to its next close pass".

## Design decisions

- **Ready-made searches, not a list of objects.** In a live show, it's hard to remember what's worth showing (James), and a hand-kept list of objects would need updating (Alexander). So the panel offers a few fixed searches, written once, that JPL answers on the day: close passes in the next 60 days, objects found in the last 30 days, comets near the Sun, the largest asteroids and the largest near-Earth asteroids. The searches never change; their answers do. Each list starts in its own order (soonest, newest, by date nearest the Sun, largest), and each row starts with what the search is about ("6 Dec · 3.2 × the Moon's distance"). They're in the empty panel and in the search field's list when it's empty, so they're there once objects are added too. The prototype replays JPL's answers for 6 Dec 2026, its "today", and leaves out objects first seen after that day (`tools/fetch-ready.sh`).
- **Search on Enter, like the GeoLocation panel.** JPL's name searches are too slow to search while typing.
- **Exact lookup first, then a broader search.** An exact designation or name answers in half a second, in any group. Only when that fails does the panel search names containing the text, and it says so while it waits.
- **Recent searches.** Clicking the empty field lists the last three searches and objects, above the ready-made searches; while typing, matching ones come first. Picking one reopens it from memory, with no call to JPL. The prototype keeps them in the browser; OpenSpace would keep them with the user's settings.
- **Search within a group.** A name search across all 1.6 million objects took about 12 s when measured on 6 Dec 2026. Limited to near-Earth objects (43,617), comets (4,096) or Jupiter trojans (16,826), the same search took under 1 s. While typing, a list offers "Search for “QQ8” in:" with each group's size; Enter uses the highlighted one. Results that don't find the object offer "Search everything".
- **A loading state that tells the truth.** What's happening, how long it can take, elapsed seconds, and Cancel. (GeoLocation shows "No results found" while it waits, which would look like a failure for JPL's longer searches.)
- **Sort by the focus.** The default group and sort follow the camera: near Earth (or the Sun), near-Earth objects sorted by how close their orbits come to Earth's; at Jupiter, Jupiter trojans by closeness to Jupiter's orbit. At Mercury, Venus or Mars, results sort by closeness to that planet's orbit. The Sort menu offers closeness to the focused planet, size and name; away from Earth it also offers Earth's orbit, as a way back.
- **Closeness worked out for any planet.** JPL gives this closeness (the MOID) only for Earth's and Jupiter's orbits, so `orbits.js` works it out from both orbits. Checked against JPL's values on 642 objects (`node tools/check-moid.js`), it agrees within JPL's rounding for 630 for Earth and 608 for Jupiter. Very close passes can be off by a few hundred thousand km, because it uses each planet's average orbit, so those distances say "about". OpenSpace knows the planets' exact positions and could do better. The database only covers our Solar System, so there's nothing to sort by near another star.
- **No boxes inside the panel.** Result rows, messages and the object card sit straight on the panel, which is already their container. Rows are separated by spacing, and a hover background shows what's clickable.
- **Rows that explain themselves, in two lines.** The name, with its group on the right ("Near-Earth", "Main belt"), then each value with a few words and the same icon as the card: "~5 m across", "2.5 million km from Earth's orbit". The closeness appears when the list is sorted by it, so the order makes sense. "~" marks an estimate. "What do these mean?" mirrors the rows: groups, shown as words, are explained in words; values, shown with an icon, carry the same icon. It lists only the groups in the current results. Icons alone weren't clear, so the words stay.
- **Four text sizes, one rule.** 20 px for the object's name, 16 px for headings, 14 px for everything you read or click, 12 px for labels and supporting details only. These are steps of Mantine's scale, but OpenSpace uses them differently: its default text is 16 px, and panel section titles are 18 px (Exoplanets) or 24 px (GeoLocation). Which size panels should use for body text is for the team. Before, there were eight sizes, and links, dropdowns and help you needed in order to act were sometimes 12 px.
- **Labels above their fields**, and dropdowns with room around the chevron.
- **Names people recognise.** "Bennu", "1998 QQ8", "1P/Halley", never internal identifiers. The full designation stays one line below.
- **A date you can read while time runs.** At 1 year per second, the day, month and clock change too fast to read. So while playing, the date shows only the parts that change about once a second or slower: "2023" at 1 year per second, "Jan 2023" at 1 month, "30 Jan 2023" at 1 day. At 1 week per second the day moves a week at a time (6, 13, 20 Dec), counted from where you pressed Play. Pausing shows the full date and time. "Go to date" is for choosing a date, so it holds still while time runs. An object's distance from Earth follows the same rule: at 1 day per second it updates once a second, and at faster speeds the card says to pause to see it.
- **A card before adding**, as Alexander suggested: name, type in plain words, size, orbit. Sizes estimated from brightness say so in the label ("Size, estimated" over 1.4–3.2 m), because most small objects have no measured size. Models from DAMIT (OpenSpace#4296) would add a fact once there's one to show.
- **"Show its path as seen from Earth", only where it helps.** Alexander plans an option to draw a trail around a body other than the Sun. Its use is objects that travel alongside Earth: 2026 QQ8 goes around the Sun every 359 days, so around the Sun its line sits almost on Earth's orbit, while seen from Earth it circles us. A dropdown of bodies before adding confused people, so every object is added around the Sun. After adding, objects whose orbit comes within 0.05 AU of Earth's get one checkbox (OpenSpace uses checkboxes, not switches, for its on/off settings), with a path length (1 month, 1 year, 5 years). The sketch draws the path around Earth, worked out from both orbits, and it follows the simulation time like any OpenSpace trail.
- **Objects passing through get a path, not an orbit.** 'Oumuamua visited once, in 2017. Its card says "Sep 2017, closest to the Sun, passing through once", and the action is "Show its path, Sep 2017": it adds the path and moves time to its visit in one step, because on today's date there'd be nothing to see. Later, "Go to its visit" brings time back.
- **Say where the data runs out.** The card shows when telescopes saw the object ("Observed" over 19 Aug – 21 Nov 2026 (94 days)). The path is solid over those dates and dotted before and after, fading further out. Under the checkbox, the card says how far the object is from Earth on the current date. When it's far, it offers JPL's next close pass (within 0.05 AU) as a jump. At a close pass, it gives JPL's distance, and when the sketch's simpler orbit disagrees, it says the drawn path isn't reliable there. A pass outside the years the sketch can show (1800–2050) is named, not offered. Each of these is one or two short lines; the reason the drawn path is approximate (the sketch leaves out the pull of Earth and the other planets) sits behind "Why?", which stays open once opened. "Why?" rather than "Learn more" says what's inside.
- **One row per added object**, standing for both scene nodes (position and trail), with "Fly to", "Show" and "Remove" written out. OpenSpace's shared Scene row uses icons alone, which most people use only now and then, so they relearn them each time. Remove sits apart at the far end, away from the everyday actions.
- **Added objects only on the panel's home view.** While a search or a card is showing, the list is hidden: the card has its own Fly to and Remove, so the same actions never appear twice on screen, and below a long results list it would be out of sight anyway. The panel has three levels, home (the added objects), results and a card, and each links one level up: a card goes back to its results, or to "← Added objects" when it didn't come from a search, and results link to "← Added objects" too. Clearing the search also goes home. The list itself follows the Exoplanets and GeoLocation panels, as Alexander asked; whether it should move to the Scene panel is open question 8.
- **Consistent with OpenSpace unless there's a strong usability or accessibility reason.** Where the prototype differs, the reason is written here. Following that line: an on/off checkbox rather than a switch, a grey search button as in GeoLocation, no uppercase labels (OpenSpace has none, and capitals are harder to read), OpenSpace's focus ring (2 px in the text colour, inside the control; outside for text links, so it doesn't cross the letters), notifications like its shared ones (bottom right, a × to close, 6 s), and links underlined on hover. Only a link inside a sentence ("Not here? Search everything") stays underlined, so it doesn't rely on colour alone (WCAG 1.4.1).
- **Sentence case everywhere** ("Added objects", "Show its path as seen from Earth"). OpenSpace mixes Title Case and sentence case; sentence case is easier to read and could be a rule for the whole GUI.
- **One way to expand.** "Why?" and "What do these mean?" look and work the same: blue words with a chevron, opening in place. OpenSpace mostly hides explanations in an ⓘ popover, which needs hovering or an extra tap and closes as soon as you move away; inline text stays put while you read it.
- **Small accessibility fixes, even where they differ from the rest of OpenSpace.** They answer problems found while trying OpenSpace and in its open accessibility issues:
  - Icons alone stay where the meaning is universal: the search magnifier and × to close.
  - The toolbar's time item says "Time", as the focus item says "Focus", instead of showing only a date.
  - Keyboard focus stays on the control you used, or moves to the nearest one after removing (OpenSpace#3116 is the same problem).
  - Small grey text is lighter than Mantine's dimmed grey (#a3a3a3 instead of #828282), because #828282 is 4.3:1 on this panel's background, under the 4.5:1 small text needs.
  - The sketch says in words what it shows (date, focus, objects), for screen readers.
  - Notifications pause while keyboard focus is on them, as Mantine's already do under the pointer, so Undo doesn't vanish mid-reach.
- **Remove without a confirmation dialog, with Undo instead.** Adding back is one click, so a dialog calling it "irreversible" isn't needed. If the view was focused on the object, it moves to the Sun first, as the Exoplanets panel does.
- **After adding, the view is the confirmation.** The object appears with a label and marker, and the card swaps "Add to scene" for "Fly to" and "Remove". No success message, though screen readers hear one. "Fly to" moves the camera to the object. Today the position node has nothing drawn on it.
- **One column of facts, each with an icon, each read the same way: label, then data.** The panel is narrow, so three tiles side by side wrapped their labels. Now every fact is a short label over a plain value: "Size" 484 m, "Around the Sun" 437 days, "Closest to Earth's orbit" 482,000 km, "Observed" 1999 – 2020. Qualifiers go in the label ("Size, estimated"), so the value stays clean. The icons help scanning; the words stay. They're placeholders (`FACT_ICONS` in `app.js`), to be replaced by a designed set. OpenSpace's own icon file has none for these ideas yet. That the path is estimated outside the observed dates is said where it shows, in the legend of the path seen from Earth. This layout won over two earlier ones the prototype let you compare: a single table, and facts grouped under headings.
- **Nothing empty, nothing folded away.** A fact with nothing to say (an unknown size, no 3D model yet) is left out rather than shown as "None". What's left is worth reading, so it's always visible: no small print, no "About this data" to open.
- **An empty state that shows what you'll get.** The empty panel has a small picture of an object on its orbit, one line on what to do, and examples to try. The picture is drawn like OpenSpace's only other illustration, the Sky Browser's "No images in view": flat greys, white outlines, no colour. The rock glides along its orbit once, the first time the panel is empty, and not at all for people who ask for less motion (the Sky Browser's loops without end, which WCAG 2.2.2 advises against). It replaces the help line under the search field, which stayed on screen after it had done its job; screen readers still hear it from the field. "Pick a group to search faster" isn't needed up front: the groups appear in the list while typing. "Added objects" appears on the panel's home view, once there's something in it.
- **Plain errors next to the search field**, with the next step, instead of developer messages in the log.

## Open questions

1. Can the search go through OpenSpace (Lua) for both APIs, the fast lookup and the slower Query API, with a way to cancel?
2. Should "Fly to" be available before adding, as in GeoLocation?
3. For objects close to Earth: an orbit from the database's elements leaves out the planets' pull, and at close passes the gap is large. At these passes, JPL's full calculation and the sketch's simple orbit give 1.4 vs 7.4 million km for 2026 QQ8 (13 Dec 2026), 4.0 vs 6.1 million km for 2006 RH120 (Aug 2028), and 37,000 km vs 3.1 million km for Apophis (13 Apr 2029). Does OpenSpace's Kepler orbit for these objects show the same gap? If so, is a path from JPL Horizons in scope for close passes? And does one switch for Earth cover the use case, or are other bodies needed?
4. Where should added objects appear in the Scene panel? Today they go to "Solar System › SBDB"; "Small Bodies" may read better.
5. Should "near Venus" mean the orbits (stable, what's shown here) or where objects are right now at the simulation time (changes as time runs)?
6. Which groups belong in the list? Main-belt asteroids (over a million) would be as slow as everything; Centaurs or trans-Neptunian objects may suit a focus on the outer planets.
7. Would the team take the labelled row actions in the shared Scene row as well, or keep them to this panel for now?
8. Should added objects live in the Scene panel instead, as one row per object? Today the Scene panel shows each small body as two rows ("Position" and "Trail") under Solar System › SBDB, so it lists parts rather than things, and this panel keeps its own list, as Exoplanets and GeoLocation do. If the Scene panel is redesigned (#3645), this list could shrink to "3 objects added · Show in Scene", with Remove in the Scene row and on the card.

9. For the ready-made searches, which "today"? The time frames ("the next 60 days", "the last 30 days") count from today, so the searches never need updating. But OpenSpace has two dates: the real one and the simulation date. If a presenter is at Apophis's pass in April 2029 and picks "Close passes in the next 60 days", should the list start now or in April 2029? The real date suits "what's in the sky this week"; the simulation date always matches the view, and JPL can answer for any date from 1900 to 2200. One way: use the simulation date and name it in the heading ("Close passes in the 60 days from 13 Apr 2029"), and offer "Found in the last 30 days" only when the simulation date isn't in the future. The prototype's answers are fixed to 6 Dec 2026, so they don't follow the Time panel yet.

## Running it locally

It's a static page: serve the folder with any web server, for example `python3 -m http.server`, and open http://localhost:8000. `tools/fetch-data.sh` saves the JPL answers again into `data/lookup` and `data/query` and JPL's list of named objects, then runs `tools/build-fixtures.py` and `tools/build-named.py`, which rebuild `data/fixtures.js` and `data/named.js`. `tools/fetch-ready.sh` saves JPL's answers to the ready-made searches into `data/ready`, then rebuilds `data/fixtures.js`.

## Credits

Data: NASA/JPL Small-Body Database ([SBDB API](https://ssd-api.jpl.nasa.gov/doc/sbdb.html), [SBDB Query API](https://ssd-api.jpl.nasa.gov/doc/sbdb_query.html), [SBDB Close-Approach Data API](https://ssd-api.jpl.nasa.gov/doc/cad.html)). Look and feel follow the OpenSpace web GUI (Mantine's dark theme). Design by r333d, built with Claude.
