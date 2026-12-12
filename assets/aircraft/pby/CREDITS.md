# Consolidated PBY Catalina model

- **Source:** FlightGear aircraft PBY-Catalina, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/PBY-Catalina.zip)
- **Authors:** Gerard Robin and Ron Jensen (engine and propeller), updated by the grtux hangar team
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model of the PBY-6A, the engines, cowlings and propellers, and the cockpit panel, instrument, ignition and crew files its XML tree places, with the textures they reference. The water bomb effects, mooring line, liveries, lights and sounds are not used.

## Changes

Civil-protection titles, emblem, registration and flags painted out of the textures. Textures converted to WebP. A few unnamed objects (hull bottom, float and gear struts, lights) are renamed so they can be selected. Machina reads the files at runtime, hides the propeller discs and the mooring line, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
