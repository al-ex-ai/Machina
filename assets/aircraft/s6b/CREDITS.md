# Supermarine S.6B model

- **Source:** FlightGear aircraft Supermarine-S.6B, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/Supermarine-S.6B.zip)
- **Authors:** Laurent Hayvel and Emmanuel Baranger (3D), Pierre Geoffroy (FDM)
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model with its floats, and the cockpit, panel, instrument, seat and pilot files its XML tree places, with the textures they reference. The liveries, wake and smoke effects, lights and sounds are not used.

## Changes

Author line, racing numbers and serials painted out of the texture, the rudder painted in the fin colour. Textures converted to WebP. Machina reads the files at runtime, hides the propeller discs, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
