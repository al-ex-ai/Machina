# Sikorsky UH-60 Black Hawk model

- **Source:** FlightGear aircraft UH-60, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/UH-60.zip)
- **Authors:** Emmanuel Baranger and Detlef Faber
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model, the main and tail rotors, and the cockpit, panel, instrument, seat and crew files its XML tree places, with the textures they reference. The optional hoist, refuelling probe, stub wings, liveries, effects, lights and sounds are not used.

## Changes

Author line and type titles painted out of the texture. Textures converted to WebP. Machina reads the files at runtime, hides the rotor blur discs and the duplicate glazing meshes, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
