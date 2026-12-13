# Kamov Ka-50 Black Shark model

- **Source:** FlightGear aircraft Ka-50, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/Ka-50.zip)
- **Authors:** Emmanuel Baranger
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model, the coaxial rotors, and the cockpit, panel and pilot files its XML tree places, with the textures they reference. The weapons, liveries, effects, lights and sounds are not used. The seat is the shared WWII fighter seat from `assets/aircraft/crew/`.

## Changes

Author line, national stars, tactical numbers, name and emblem painted out of the texture. Textures converted to WebP. Machina reads the files at runtime, hides the rotor blur discs and the duplicate glazing meshes, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
