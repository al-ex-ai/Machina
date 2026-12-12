# Dornier Do X model

- **Source:** FlightGear aircraft DO-X, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/DO-X.zip)
- **Authors:** Emmanuel Baranger, with the interior, instruments and liveries by Marc Kraus
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model, the engine nacelles and propellers, and the cockpit, engineer's station, navigation and radio cabin, instrument, seat and crew files its XML tree places, with the textures they reference. The registration overlay, anchor, liveries, wave and smoke effects, lights and sounds are not used.

## Changes

Author line painted out of the texture. Textures converted to WebP. Machina reads the files at runtime, hides the propeller blur discs and the duplicate glazing meshes, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
