# Grumman HU-16 Albatross model

- **Source:** FlightGear aircraft HU-16A-Albatross, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/HU-16A-Albatross.zip)
- **Author:** ePilot
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model, propellers, engines, floats, retracted gear and wheel wells, doors, and the military flight deck, panel, instrument and seat files its XML tree places, with the textures they reference. The civil panel, drop tanks, HUD, liveries, effects, lights and sounds are not used. The two pilot figures are the shared general aviation pilot from `assets/aircraft/crew/`.

## Changes

Airline titles, registrations and flags painted out of the texture. Textures converted to WebP. Machina reads the files at runtime, hides the propeller discs, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
