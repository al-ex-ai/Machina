# Douglas DC-6B model

- **Source:** FlightGear aircraft dc6, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/dc6.zip)
- **Authors:** Syd Adams and Ron Jensen
- **License:** GPL-2.0 (see `LICENSE` in this folder). The package carries no license file of its own; it is distributed in FlightGear's FGAddon repository, which only accepts GPL-2.0-or-later content, so the GPL-2.0 text is included here.

## Files used

The exterior model, the flight deck, cabin and instrument files its XML tree places, and the textures they reference.

## Changes

Airline titles and tail logos painted out for a neutral livery. Textures converted to WebP. Machina reads the files at runtime, hides the propeller blur discs, places sub-models with FlightGear's own offsets, settles the nose oleo from its own compression animation, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
