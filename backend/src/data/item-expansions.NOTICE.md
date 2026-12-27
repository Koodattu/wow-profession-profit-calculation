# Item expansion reference

Derived from [erorus/shatari-data](https://github.com/erorus/shatari-data),
Copyright 2026 Gerard Dombroski, licensed under the Apache License, Version 2.0.
A copy is included in `item-expansions.LICENSE`.

Copper modified the data by merging the historical item-to-era mapping with the
era fields in Undermine Exchange's generated public mainline item catalogs and
removing other fields. Source URLs, source commit, retrieval time, SHA-256 source
checksums and a normalized content checksum are embedded in the compressed file.
World of Warcraft game data originates with Blizzard Entertainment.

See `docs/item-expansions.md` for semantics, limitations and the update procedure.

# Item and pet catalog

`item-catalog.json.gz` holds icon names, quality, class, vendor sell price and
battle pet names from Undermine Exchange's generated public mainline catalogs.
Source URLs and SHA-256 source checksums are embedded in the compressed file.
Refresh it from `backend/` with `bun run update-item-catalog`. World of Warcraft
game data originates with Blizzard Entertainment.

# WoW Forever items and recipes

`forever-item-catalog.json.gz` holds the same item fields for WoW Forever, plus
name suffixes and vendor purchase prices. `forever-professions.json.gz` holds its
recipes. Both combine Undermine Exchange's generated public catalogs, client data
tables from [wago.tools](https://wago.tools) and the Blizzard API. Refresh them from
`backend/` with `GAME=forever bun run update-item-catalog`, then
`GAME=forever bun run update-forever-professions`.
