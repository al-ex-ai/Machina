# Roadmap

One milestone per week. Each milestone ends with everything committed, `npm test` green, and a short demo.

## M0. Foundation (done)

- Data-driven builders (fixed-wing, rotorcraft, tracked), selectable parts, explode, deep links
- Generated airliners measured against published specs

## M1. Original app design (done)

- "Hangar" design system: blueprint grid, mono data readouts, dark, light and Blueprint themes (`?theme=light`, `?theme=blueprint`)
- Home with live stats, category cards, gallery with 3D thumbnails, search and sort
- Category pages, model page with part tree, heads-up readout, tool dock, spec sheet, previous and next
- Keyboard: Esc, E explode, P person, R reset, S select, X x-ray
- Phone layout: viewer first, scrolling navigation, compact dock
- Accessibility: readable contrast in both themes, skip link, labelled 3D region, announced part details and loading, expand state on the part tree, reduced-motion support

## M2. Real models (done, ahead of plan)

- Open-licensed FlightGear models loaded at runtime (AC3D loader, parsing in a Web Worker)
- Asset pipeline: `scripts/import-fg.js`, sub-model placement with FlightGear offsets, file-scoped part rules, split rules for repeated parts, rest-on-tailwheel, texture swaps for custom liveries
- Nine aircraft: A380, 747-400, 787-8, A320neo, 737-300 (Machina livery), Cessna 172 with cabin, Robin DR400, Piper J-3 Cub, EC135
- Second batch: Boeing 707, DHC-6 Twin Otter, Cessna 337 Skymaster, Ercoupe, EC130, 1903 Wright Flyer (new Historic group)
- Studio HDRI lighting, ambient occlusion, on-demand rendering, textures capped at 2048 px
- X-ray view, 1.8 m scale figure
- Verification: size against published specs with documented tolerances, left/right side check, license and credits required for every asset

## M2.5 Parametric detail and drawings (done, ahead of plan)

- Three-view drawings as exact vectors: silhouettes, creases, open edges and part intersections, clipped with a depth buffer, laid out on A3 at a standard scale with sections, dimensions, centerlines and a title block
- Window and door outlines carried from the model data into the drawings, and dropped where they are seen edge-on
- Generated detail on parametric models, with no per-model tuning: panel seams and window recesses as height maps, framed windows, wing spar and rib lines, hinge gaps on movable surfaces, fan blades, rounded inlet lips and exhaust sleeves, tread, torque links and braces on the gear, antennas, beacons, pitot probes and the APU exhaust
- Smoother lofts: fuselage rings close up where the outline bends
- Livery presets for any parametric model: Machina, factory demonstrator, polished metal, factory primer, plain white

## M2.6 Mesh to parametric, and an accuracy benchmark (done, ahead of plan)

- `npm run convert`: a detailed mesh becomes a parametric model by slicing, with no per-model settings. Robust to the usual simulator mess: misnamed parts, a tail inside the wing part, tires mapped to the wrong gear, helper slivers, fin roots inside the fuselage mesh
- Builder: several main gear legs per side (body and wing gear), inner and outer engines, canted winglets
- `npm run benchmark`: silhouette overlap against an answer key, in three views
- Converted: A320neo, 787-8, 747-400, 707-320B. The A380 source has no horizontal tail and is left out

## Public release (done, moved up from M7)

- Public repository at [github.com/al-ex-ai/Machina](https://github.com/al-ex-ai/Machina) and the live site at [machina.al-ex.ai](https://machina.al-ex.ai)
- Deploys are a git push: the server checks out the commit and stamps it onto every module URL so caches pick up new code
- Soviet set (Tu-134A, Il-76TD) and the Concorde with cockpits, neutral liveries and a validation gate in the tests

## M3. Compare (done)

- Two to four models lined up wingtip to wingtip on one apron, or stacked on one spot as the real aircraft (largest at the bottom, the others taxiing in one by one), at true scale
- Spec table with each value against the first model picked, the largest value marked and rows that agree dimmed
- A three-view silhouette sheet at one scale: side and front on a shared ground line, top under the side view
- "Line up all": every listed model on one apron, sorted by length, span, height, weight, speed or first flight
- One screen with tabs (Line-up, Overlay, Silhouettes, Specs) instead of a long page; the silhouette sheet scales to fit
- Opened from the Compare tab or the compare button on any model page; the selection lives in the URL

## M3.5 Flight (done)

- Takeoff and landing for every listed airplane, from published rotation speeds, approach speeds and ground rolls
- Gear, doors, oleos, flaps, elevator, propellers and wheels moved by each model's own FlightGear animations, groups, selects and expressions included
- Follow, runway spotter, chase and cockpit cameras; pilots at each type's captain eye point, seats in every x-ray
- Live cockpits: yokes, sticks, pedals, throttles and levers follow the controls; analog gauges from the FlightGear instrument animations, FlightGear 2D panels drawn in 3D, and drawn glass screens (PFD, ND, engines) in a Boeing or Airbus manner
- Takeoff, landing and cockpit rules in MODEL_STANDARD.md, checked frame by frame by the tests

## M3.6 Flight conditions (in progress)

- Conditions for every airplane, scaled from its own figures: day, dusk or night; calm, crosswind or gusty; dry or wet runway; sea level, hot day or high and hot; light, typical or heavy load (done)
- Exterior lights by era, placed from each model's shape: steady navigation lights, flashing red beacon, white strobes (one flash, two on Airbuses), landing lights that light the runway (done)
- Runway, approach and threshold lights, windsocks and stars after dark; crabbed crosswind approaches with a de-crab in the flare (done)
- Circuit: the takeoff, a left-hand circuit at 500 ft and the landing as one flight, turns at 25 degrees of bank sized from each airplane's own approach speed, gear and flaps down on the downwind leg, compass and attitude indicator following the turns (done)
- Water: flying boats take off and land in a harbour, floating at their draft, over the hump and onto the step, with spray and a wake; landing on the step and afloat again (done)
- Helicopters: rotor run-up, hover, transition and climb; a decelerating approach to the hover and a vertical set-down; the circuit; rotors turning, tandem and coaxial opposite ways (done)
- Next: failures (engine out after V1, gear that will not come down), a grass strip for light airplanes, then You fly it (rotate and flare yourself, scored against the published profile)

## M4. Deeper detail

- Animations from the FlightGear model data: flaps, slats, gear retraction, rotors and propellers (done for airplanes with the flight scenes; rotors still to do)
- Labels with leader lines and a measure tool (click two points)
- Cutaway view and richer part data sheets
- Machina livery for engines and any remaining plain models

## M5. More aircraft and categories (in progress)

- Shipped: 777, A380 real mesh, 707 full package, Spitfire Mk IX, P-51D (Warbirds collection), Helicopters category with classes and collections, Ju 52, Constellation L-1049H, DC-3, DHC-6, EC135, Tu-154B-2, Tu-144D, Yak-40, XB-70, Bell X-1, Caravelle, ATR 72, DC-10, DC-6B, CH-47D Chinook, Alouette III, B-17F, Bf 109 G-14, Lancaster B.I, Ju 87 B-2, He 111 H, Mosquito FB Mk VI, B-25J, Hughes H-4 Hercules (new Flying boats class), Dornier Do X, Boeing 314 Clipper, PBY Catalina, HU-16 Albatross, Supermarine S.6B, Macchi-Castoldi M.C.72, UH-1H, UH-60, Mi-24V (new Attack helicopters class), S-64E Skycrane, Ka-50
- In the workshop: Tu-154M (below the standard)
- Space category from NASA's public-domain models: Space Shuttle, ISS, Hubble, Curiosity

## M6. Data and authoring

- JSON Schema for model files, validated in CI
- Documented import workflow and contribution guide
- Live part-mapping tool: click a mesh, assign it to a part, save the rules

## M7. Share

- Export: PNG screenshot, glTF model
- Embeddable viewer for a single model
- Public gallery page with every model's drawing sheet

## M8. Polish and release

- Compressed textures and a per-model size budget
- Performance pass on phones
- README with screenshots, release v0.1
