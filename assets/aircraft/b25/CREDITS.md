# North American B-25J Mitchell model

- **Source:** FlightGear aircraft B-25, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/B-25.zip)
- **Authors:** Emmanuel Baranger, Brett Harrisson and Laurent Hayvel
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model, the cockpit, panel, instrument, radio, gun, seat and crew files its XML tree places, and the textures they reference. The liveries, bombs, guns' effects and lights are not used.

## Changes

National insignia, theatre bands, nose art and the author line painted out of the texture. Textures converted to WebP. Machina reads the files at runtime, hides the propeller blur discs and the duplicate glazing meshes and the boarding ladder, places sub-models with FlightGear's own offsets, settles the nose oleo from its own compression animation, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
