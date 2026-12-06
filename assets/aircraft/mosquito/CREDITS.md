# de Havilland Mosquito FB Mk VI model

- **Source:** FlightGear aircraft mosquito, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/mosquito.zip)
- **Authors:** Ludovic Brenta and Detlef Faber
- **License:** GPL-2.0 (see `LICENSE` in this folder). The package carries no license file of its own; it is distributed in FlightGear's FGAddon repository, which only accepts GPL-2.0-or-later content, so the GPL-2.0 text is included here.

## Files used

The FB Mk VI exterior model, the propellers, the cockpit, instrument and crew files its XML tree places, and the textures they reference. The B Mk XVI model, the drop tanks, bombs, rockets, pylons and liveries are not used.

## Changes

Roundels, fin flashes, invasion stripes, squadron codes and serial painted out for a neutral livery. SGI textures converted to PNG, then textures to WebP. Machina reads the files at runtime, hides the propeller discs, places sub-models with FlightGear's own offsets, lowers the gear from its own animation, spins the wheels on their axles, rests the aircraft on its tail wheel, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
