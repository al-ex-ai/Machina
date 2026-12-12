# Boeing 314 Clipper model

- **Source:** FlightGear aircraft Boeing314, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/Boeing314.zip)
- **Authors:** FlightGear Boeing 314 contributors (the package names no author)
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model with its flight deck, and the seat, engineer lever, navigator table and bubble sextant files its XML tree places, with the textures they reference. The anchors, liveries, 2D panels, wake effects and sounds are not used. The two pilot figures are the shared airline pilot from `assets/aircraft/crew/`.

## Changes

Airline titles, flags, registration and logos painted out of the textures. SGI textures converted to PNG, then to WebP. Machina reads the files at runtime, hides the propeller discs, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
