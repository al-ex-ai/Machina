# Aérospatiale Alouette III model

- **Source:** FlightGear aircraft Alouette-III, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/Alouette-III.zip)
- **Authors:** Gerard Robin and GrTuxTEAM, with David, Josh (flight model) and Thorsten Renk
- **License:** GPL-2.0 (see `LICENSE` in this folder, the package's own COPYING file)

## Files used

The exterior model, the cockpit, crew, panel, instrument and rotor files its XML tree places, and the textures they reference.

## Changes

The marking overlays (national roundels, service titles and registration), the rescue rope and figures, the third crew figure, the light volumes, the skis and the assembly template are left out. Texture references are pointed at the package's `Textures` folders, which FlightGear finds through its texture path. The rotor's three blades are placed at 0, 120 and 240 degrees, the azimuths FlightGear's animations give them. Textures converted to WebP. Machina reads the files at runtime, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
