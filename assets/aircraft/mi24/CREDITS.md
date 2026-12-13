# Mil Mi-24V Hind model

- **Source:** FlightGear aircraft Mil-Mi-24, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/Mil-Mi-24.zip)
- **Authors:** Emmanuel Baranger, with panels by Sergei Solyshko
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model of the Hind-E (Mi-24V), the main and tail rotors, and the cockpit, panel, instrument, seat and crew files its XML tree places, with the textures they reference. The Hind-F cannon, weapons, liveries, effects, lights and sounds are not used.

## Changes

Author line, national stars and tactical numbers painted out of the texture. Textures converted to WebP. Machina reads the files at runtime, hides the rotor blur discs and the duplicate glazing meshes, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
