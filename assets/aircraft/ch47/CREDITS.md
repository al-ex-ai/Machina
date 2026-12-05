# Boeing CH-47 Chinook model

- **Source:** FlightGear aircraft ch47, downloaded from the official FlightGear aircraft mirror (mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/ch47.zip)
- **Authors:** Syd Adams (3D model), Melchior Franz, Maik Justus (flight model) and AndersG
- **License:** GPL-2.0 (see `LICENSE` in this folder). The package carries no license file of its own; it is distributed in FlightGear's FGAddon repository, which only accepts GPL-2.0-or-later content, so the GPL-2.0 text is included here.

## Files used

The model, the instrument files its XML tree places, and the textures they reference. Of the package's four liveries only the grey and red one (`paint3`) is kept.

## Changes

National markings painted out for a neutral livery, and the model points at the kept livery instead of the package's default one. The two crew seat objects are renamed from `Cube` and `Cube.001` to `CrewSeat.L` and `CrewSeat.R`. Textures converted to WebP. Machina reads the files at runtime, places sub-models with FlightGear's own offsets, and groups the named objects into selectable parts.

These files are distributed under their own license, separately from Machina's code, which is MIT licensed.
