# Bell UH-1H Iroquois model

- **Source:** FlightGear aircraft UH-1, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/UH-1.zip)
- **Authors:** Emmanuel Baranger, with Simon Lister and Maik Justus (3D) and StuartC (twin version)
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model of the UH-1H, the main and tail rotors, wipers, and the cockpit, panel, instrument, seat and crew files its XML tree places for that version, with the textures they reference. The Bell 212 and 412 parts, weapons, sprayers, liveries, effects, lights and sounds are not used.

## Changes

Author line and nose art painted out of the texture. Textures converted to WebP. Machina reads the files at runtime, hides the rotor blur discs and the duplicate glazing meshes, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
