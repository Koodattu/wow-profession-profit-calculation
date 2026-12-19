# Price history and compaction

Unused current-market variant definitions enter a 30-day retirement grace period during daily maintenance. Any returning listing clears the marker before publication. Cleanup only removes definitions still unreferenced after the grace period; current listings and historical prices are untouched. Writers hold a shared transaction lock and cleanup takes the matching exclusive lock, skipping the sweep if a publication is active. Migration 0015 adds the nullable marker and a reference index; it does not immediately delete definitions or shrink database files. Stable external variant keys survive re-creation even if an internal integer ID changes.

## Indexed history (opt-in)

Migration 0017 adds the `history_files` catalog and guards sealed dates against
late SQL writes. It moves no observations. All backend instances must have this
reader, the same database and the same durable `HISTORY_ARCHIVE_DIR` before
publishing any files. Default maintenance continues the legacy policy below.
Compose forwards `INDEXED_HISTORY` to the backend with a default of `false`.
Use the [staged cutover](indexed-history-cutover.md) before enabling it.
Explicit CLI conversions work independently of the flag. Turning the flag off
stops new automatic conversions and keeps existing files readable.

In indexed mode, today and yesterday UTC remain mutable. After weighted rollup,
maintenance processes older commodity snapshots, raw and JSONB realm observations,
and both daily tables, one source and date per transaction. This includes the
initial backlog. The application retains the entire detail and summary series
indefinitely. The same indexed day serves recent queries and permanent recovery.
The 30-day chart boundary still applies. `RAW_SNAPSHOT_RETENTION_DAYS` still
controls refresh-log pruning and the realm cadence lookup horizon.

Each version-1 `.whi` file contains gzip blocks of item-ordered series, a compressed
directory and its four-byte little-endian length. The directory holds original
UTC times, item ranges, offsets, byte lengths and block SHA-256 digests. Its own
digest is in the filename and database. Each series preserves IDs, repeats,
microseconds, nulls, original integer columns and exact total residuals. The
decoder reconstructs typed SQL records without converting large numeric fields
to JavaScript numbers. The chart reader takes one repeatable-read snapshot and
combines selected series with SQL history. Equal timestamps choose the highest
original ID for both commodity and selected-realm charts. Missing or corrupt
selected files fail the read. The reader caches up to 4,096 complete immutable
item days per process with a filesystem identity check on each hit. Mutable
data and partial hours still come from SQL or a fresh decode. In UTC the
reader batches pooled calculations by complete days and queries only the
items without commodity history for automatic realm fallback.

Publication requires local filesystem hard links, file sync and, on Linux,
directory sync. A private partial file is flushed and linked without overwriting
an existing name. The writer reads the final file into a temporary table and
compares both directions with `EXCEPT ALL` against the source under a writer
lock. Detailed records also require matching weighted summaries. The SQL rows
are removed and the catalog entry inserted in the same commit. A failed
transaction leaves SQL authoritative. An unreferenced file may remain. Retrying
identical content reuses it after verification. Do not remove unreferenced
files while any reader or backup may depend on them.

### Operation and recovery

Run from the backend with the intended database and archive mount. Back up
before conversion. Rehearse on an isolated restore first. Allow room for the
files, old SQL allocation, temporary decoded rows, sorts, WAL and a backup pair.
Normal maintenance does not rewrite tables. File growth and reclaimed database
pages can overlap until a separately scheduled physical reclamation.

```sh
bun run indexed-history seal 2026-09-20
bun run indexed-history convert /archives/commodity_snapshots-DATE-UUID.ndjson.gz
bun run indexed-history verify
bun run indexed-history restore 2026-09-20
```

- `seal` moves one completed UTC date across the four sources, with independent
  commits. It requires existing rollups. A partial run can be retried.
- `convert` checks the legacy gzip, uncompressed SHA-256 and row count against
  the adjacent manifest. It parses exact values through PostgreSQL, refuses
  conflicting dates and leaves both original files in place. Old archives
  remain recoverable by the legacy instructions below. Keeping both generations
  costs additional space. Retire originals only after a separately reviewed
  backup rotation and restore check.
- The existing backup takes the database dump first and then archives the
  entire volume except partials. Keep both together. Restore the dump and the
  matching tar to a fresh database and volume before starting readers. Run
  `verify` to validate every cataloged file, digest and row count. Verify
  legacy archives separately. Extra files from interrupted transactions or
  later commits are ignored.
- For rollback stop automatic conversion and writers. `restore` returns the
  whole date, including its summaries, to SQL atomically. Realm details return
  as raw rows. Foreign keys and duplicate IDs still apply. Use the matching
  database dump for catalog references and sequence positions. Never reset
  live sequences. The command keeps files intact and a retry is a no-op.
  Restore the date before late imports and explicitly reconcile affected
  summaries. For a pre-0017 reader restore every required date first or
  restore the complete original backup pair and reconcile subsequent writes.
  Do not simply downgrade an application with cataloged history.

## Legacy SQL and gzip storage

Keep detailed observations in PostgreSQL for 30 days by default (`RAW_SNAPSHOT_RETENTION_DAYS`). Keep daily summaries indefinitely. Before removing any older UTC day's observations, write and verify a compressed archive. The Compose `price_history_archives` volume is mounted at `/archives` and survives container replacement. Outside Compose, `HISTORY_ARCHIVE_DIR` defaults to the repository's ignored `backups/price-history` directory.

Within that 30-day window, completed days older than two UTC calendar days are stored in `realm_history_blocks`, one JSONB block per item, connected realm, region and day. PostgreSQL compresses these larger values. Today and the preceding days remain ordinary `realm_snapshots` rows. The `realm_history` view expands both formats into the same observations; charts, rollups and archives read through it. Packing is not a daily average: every original ID, microsecond timestamp, null, quantity, auction count and exact numeric total survives. Repeated observations keep their individual weights.

Packing runs after archival in daily maintenance. Each day uses one transaction, a shared maintenance advisory lock and a short-timeout write lock on raw realm history. Existing blocks and late raw observations are combined, expanded, and compared in both directions with `EXCEPT ALL` before any raw rows are deleted. A mismatch rolls back that day. Concurrent packing/archival cannot publish overlapping formats. Query callers filter `history_day` as well as timestamps so unrelated blocks need not be expanded. Sampling cadence considers both raw and packed observations.

The archive preserves every saved snapshot column. It cannot recover original individual auction listings or variants that were never stored in older snapshots. Current auction state is still refreshed separately. Tracked realm history defaults to one observation per UTC hour; `REALM_HISTORY_INTERVAL_HOURS` can explicitly reduce that sampling frequency. History coverage remains all commodities and the tracked profession realm items; broad realm discovery does not automatically create history for every non-profession item.

## Statistical contract

For each item, region, UTC day, and connected realm where applicable:

- Daily average = `sum(total_value) / sum(total_quantity)`, rounded once to copper.
- `total_value` is the sum of listing unit price times available quantity for commodities, or the actual listing buyout totals for realm auctions. New observations retain this exact integer as a decimal database value, including values too large for JavaScript's safe integer range.
- `observed_quantity` and `sample_count` retain the weights needed to combine daily summaries correctly in later rollups.
- Daily minimum/maximum are the lowest/highest observed per-unit prices. Displayed daily quantity is the average available quantity per observation, not the sum of repeated observations.
- An auction seen in several snapshots contributes to each observation. These are quantity-weighted observations of listed supply, not completed sales or a time-weighted sales price.
- Legacy snapshots lack exact value totals. Their existing rounded average times quantity supplies an approximation, marked by `average_is_exact = false`. Old daily rows whose raw data is already unavailable remain intact; missing precision cannot be reconstructed.
- Exact daily medians cannot be derived from hourly medians. Daily median is unavailable. Current realm medians are also unavailable when combining multiple variant distributions. No average of medians is presented as a median.
- The separately labeled EU realm benchmark remains the unweighted average of realm minimum prices. It is a realm-comparison statistic, not the quantity-weighted pooled auction average.

Charts through 30 days use detailed observations. Six-month, one-year, and all-time charts use daily summaries, including a weighted average line. Long-term daily data and archives have no automatic expiration.

## Reading and reusing history

Item history opens on the lowest listing price. The measure selector also offers the quantity-weighted average, median where available, or a comparison. Listed supply has its own aligned chart and unit scale. Timelines use elapsed time and straight segments between adjacent observations; missing hours/days and unavailable quotes leave gaps. Hourly labels use the browser time zone; daily dates use UTC.

The summary compares the first and latest recorded values in the loaded range, not its minimum/maximum or guaranteed full coverage. Item API records add `resolution` (`hourly`, `daily`, or `current`), nullable `sample_count`, and nullable `average_is_exact`. A current quote used when history is absent is explicitly labeled; it is never treated as a daily summary. Daily records expose sampling and precision. Older data without recoverable metadata remains unavailable rather than receiving invented counts.

Recipe history estimates one craft using each item's last known lowest quote. Missing timestamps carry the last quote forward; an explicitly unavailable quote clears it. Unresolved required materials prevent a partial cost total. Current-quote fallbacks do not create historical recipe points. Daily recipe estimates combine each item's independent daily low, which may have occurred at different times. These are listed-price scenarios, not observed sales or realizable historical profits.

Range, item measure/view and linked realm are kept in the URL. Copy history link omits the navigation breadcrumb and includes the selected realm when relevant. Opening a valid realm link applies that scope before prices load; an unavailable realm can be replaced in the navigation. Links use rolling ranges, so revisiting them can show newer data.

View observations is available for every range, with 25 rows per page. Download CSV includes **all loaded records**, exact integer copper values, UTC times, market/realm or recipe/scenario context, and daily precision where applicable. Blank cells mean unavailable; zero remains zero. The CSV is a snapshot of loaded observations, not a download of the raw archive. Approximate daily averages remain approximate even when represented as integer copper.

## Maintenance guarantees

The first run of the weighted rollup implementation recomputes all raw history that is still available. Later runs revisit complete UTC days starting one day before the last successful weighted rollup. A separate `quantity-weighted-rollups` job marker prevents the old arithmetic-average maintenance marker from skipping this backfill. Reruns replace a day's aggregate rather than double-counting its observations.

For each expired UTC day and source table, compaction uses a repeatable-read transaction to:

1. Compare every source group's row count, total quantity, total value, average, minimum, and maximum with its stored daily summary.
2. Stream the source rows to a new gzip-compressed NDJSON file without parsing database numeric values through JavaScript floating point.
3. Flush the archive, decompress it, and verify its uncompressed SHA-256 and record count.
4. Publish a JSON manifest and flush it and the containing directory on Linux.
5. Delete exactly the archived rows and check the affected row count before committing.

An incomplete rollup, unwritable archive directory, corrupt archive, or database conflict prevents that day's deletion. A crash after publishing an archive but before committing may leave a duplicate archive on retry; the original snapshot IDs allow deduplication. Archive filenames are unique and existing files are never overwritten. Failed `.partial` files are not verified archives and can be removed only after checking that the database still retains their observations.

Late imports into an already compacted day require reconciliation with its archive. Compaction refuses mismatching daily totals rather than silently overwriting the preserved summary. The ordinary fetcher records present-time observations, so this does not affect normal ingestion.

## Verification and recovery

Verify a file and its manifest from the backend environment:

```sh
bun run verify-history-archive /archives/commodity_snapshots-DATE-UUID.ndjson.gz
```

The manifest identifies the source table, UTC day, record count, and SHA-256 of the uncompressed NDJSON. The integration test verifies that decompressed records can be read back through PostgreSQL's `json_populate_record` without losing the exact value total.

Packed realm observations are expanded before archival, so archive manifests and recovered `realm_snapshots` records retain the existing format. Database dumps contain both `realm_snapshots` and `realm_history_blocks`; restoring only the former does not restore all recent history. Current variant metadata lives in `realm_variants`, referenced by `realm_latest.variant_id`. Listings use version-1 JSON tuples `[auctionId, totalBuyout, quantity, bid, timeLeft]` internally; HTTP listing responses continue returning named fields.

For recovery, first verify the file, then decompress it and import each JSON line into an isolated recovery database with the matching snapshot schema using `json_populate_record(NULL::commodity_snapshots, record::json)` or its realm equivalent. Restore original IDs and deduplicate by ID if several archives cover the same day. Do not restore directly over live history or reset live sequences without a reviewed recovery plan.

Database dumps alone do not contain the archive volume. The Compose `db-backup` service first takes a database dump, then bundles the archive volume into a matching `price-history-TIMESTAMP.tar`. Keep both files together and copy both off-host. Local archives protect against calculation mistakes and database compaction; an off-host copy is required to protect against loss of the VM's disk. Never use `docker compose down -v` on this stack unless intentionally deleting both database and archives.

Compaction makes PostgreSQL space reusable; it does not necessarily immediately shrink the filesystem allocation. No automatic `VACUUM FULL` or table rewrite is performed.
