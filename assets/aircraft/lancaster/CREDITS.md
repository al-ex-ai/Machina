# Avro Lancaster B.I model

- **Source:** FlightGear aircraft Avro-Lancaster, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/Avro-Lancaster.zip)
- **Author:** Emmanuel Baranger
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model, the cockpit, panel, instrument, radio and crew files its XML tree places, and the textures they reference. The squadron liveries, bombs, guns' effects and lights are not used.

## Changes

Roundels, fin flashes, squadron codes, serial and the author line painted out for a neutral livery. Textures converted to WebP. Machina reads the files at runtime, hides the propeller blur discs and the duplicate glazing meshes, places sub-models with FlightGear's own offsets, lowers the gear from its own animation, rests the aircraft on its tail wheel, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
