# Boeing B-17F Flying Fortress model

- **Source:** FlightGear aircraft B-17, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/B-17.zip)
- **Author:** Emmanuel Baranger
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model, the four engine models, the cockpit, panel, instrument, seat, bombsight and crew files its XML tree places, and the textures they reference. The squadron liveries, bombs, guns' effects and lights are not used.

## Changes

The author line painted out of the texture. Textures converted to WebP. Machina reads the files at runtime, hides the propeller blur discs and the duplicate glazing meshes, places sub-models with FlightGear's own offsets, rests the aircraft on its tail wheel, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
