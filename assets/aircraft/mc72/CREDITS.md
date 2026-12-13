# Macchi-Castoldi M.C.72 model

- **Source:** FlightGear aircraft Macchi-Castoldi-MC72, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/Macchi-Castoldi-MC72.zip)
- **Authors:** Vespasiano and Emmanuel Baranger, updated by Patrizio Mellis
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model with its floats and contra-rotating propellers, and the cockpit, panel, instrument and pilot files its XML tree places, with the textures they reference. The liveries, wake and smoke effects and sounds are not used.

## Changes

Author lines, serials and the national rudder stripes painted out of the texture, the rudder painted in the fuselage red. Textures converted to WebP. Machina reads the files at runtime, hides the propeller discs, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
