# Indexed price history cutover

Use an exclusive deployment window for this project. The coordinator must
hold the deployment timer, other conversions and backup rotation. The new
backend must serve **every** history reader before the first seal. Leave
`INDEXED_HISTORY=false` throughout manual conversion. Startup and the daily
maintenance job process the entire remaining backlog when it is true.

## Release contents

Ship these paths together from the same revision.

```text
.env.example
docker-compose.yml
backend/package.json
backend/src/config/env.ts
backend/src/db/schema.ts
backend/src/db/migrations/0017_indexed_history.sql
backend/src/db/migrations/meta/0017_snapshot.json
backend/src/db/migrations/meta/_journal.json
backend/src/scripts/indexed-history.ts
backend/src/services/auction-refresh.ts
backend/src/services/history-file.ts
backend/src/services/history-relation.ts
backend/src/services/indexed-history.ts
backend/src/services/market-history.ts
backend/src/services/price-history-archive.ts
backend/src/services/price-maintenance.ts
```

Include `backend/test/indexed-history.integration.ts`, this guide and
`docs/price-history.md` in the review. The optional local measurements are in
`backend/experiments/indexed-history/rehearsal.ts` and its README. Exclude
the Python prototypes, experimental recipe reader, fixtures and backups.
The auction refresh change preserves realm sampling cadence across a seal.

## Space gates

The December 19 estimate assumes one filesystem. Measure again after the
image build, after each backup and between dates. Check PostgreSQL data,
temporary space, WAL, the archive volume, backup directory and Docker storage
independently when split. Coordinate the shared host reserve with other apps.

| Phase | Incremental allowance | Free space before phase |
| --- | ---: | ---: |
| New pre-conversion dump and archive tar | 2.72 GiB at the snapshot size | 8 GiB |
| SQL seals and one rewrite at a time | 0.4 GiB new files, 1 GiB retained WAL growth, 1 GiB scratch | 5 GiB |
| Legacy conversion after SQL reclamation | 0.75 GiB new files plus scratch and WAL | 5 GiB |
| Replacement pair while originals remain | approximately 4 GiB including both formats | 6 GiB or actual pair plus 2 GiB, whichever is larger |

Keep at least 2 GiB free throughout. These are planning allowances. Raise
them if a pilot, the actual dump, another workload or a large rewrite needs
more. WAL generation varies with checkpoints. Retained WAL can exceed
`max_wal_size`. Stop between dates if WAL grows without recycling, free
space trends below budget, refreshes queue or API latency degrades. Recheck
after a checkpoint. Do not remove WAL or either original backup component.
Use a separate host with room for an expanded database and archive for
restore drills. No same-host duplicate restore is included above.

## Preflight and reader deployment

Run the Bash sections separately from the project directory with the actual
production Compose files, project name, env and override used by the coordinator.
Confirm the service IDs and durable mounts match before continuing. Set
`BACKUP_PATH` to the resolved host backup directory. The gates below assume
that all storage shares its filesystem.

```bash
set -euo pipefail
: "${COMPOSE_FILE:?set the complete production Compose file list}"
: "${BACKUP_PATH:?set the existing backup directory}"
dc() { docker compose --profile app "$@"; }
dbsql() {
  dc exec -T db sh -ec 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
}
hist() { dc exec -T backend bun run indexed-history "$@"; }
space() {
  local kib
  kib=$(df -Pk "$BACKUP_PATH" | awk 'END {print $4}')
  echo "Available KiB $kib"
  (( kib >= $1 * 1024 * 1024 ))
}
inspect_space() {
  dc exec -T db sh -ec 'df -Pk "$PGDATA" "$PGDATA/pg_wal"'
  dc exec -T backend sh -ec 'df -Pk /archives && du -sk /archives'
  dbsql <<'SQL'
SELECT version(),current_setting('TimeZone'),pg_database_size(current_database());
SELECT pg_current_wal_insert_lsn(),sum(size),current_setting('max_wal_size') FROM pg_ls_waldir();
SELECT relname,pg_total_relation_size(oid) FROM pg_class WHERE relname IN
 ('commodity_snapshots','realm_snapshots','realm_history_blocks','commodity_daily','realm_daily');
SQL
}
dc ps
inspect_space
export INDEXED_HISTORY=false
dc build backend
space 8
docker compose --profile backup run --rm --no-deps db-backup
space 5
```

Record the pair's timestamp and checksums, preserve a redundant copy and
confirm recovery in isolation before changing ownership of any history.
Use the matching old release to check a pre-0017 backup. Confirm that the
active stack uses PostgreSQL 16.16, UTC and Bun 1.4.4. Migration 0017 creates
the catalog and triggers only. Schedule it between writers.

```bash
dc run --rm --no-deps backend bun run migrate
dc up -d --no-deps --wait backend
dc exec -T backend sh -ec 'test "$INDEXED_HISTORY" = false && test -w /archives && bun --version'
hist verify
inspect_space
```

Wait for successful startup refresh and weighted rollups. Avoid hourly
refresh at minute 05, daily maintenance at 03:15 container time and any
running job. Compare recorded item charts and a recipe involving multiple
items before and after the pilot. Use stable time windows and exclude
legitimate new market updates from the comparison.

## Pilot and SQL backfill

Start with a populated recent day older than yesterday UTC. The first
command lists eligible dates including summary-only dates. Run this once
per window. The explicit upper limit prevents accidentally running the
whole backlog in one go.

```bash
days=$(dbsql <<'SQL'
SET TIME ZONE 'UTC';
SELECT d FROM (
 SELECT DISTINCT snapshot_time::date d FROM commodity_snapshots
 UNION SELECT DISTINCT snapshot_time::date FROM realm_snapshots
 UNION SELECT DISTINCT day FROM realm_history_blocks
 UNION SELECT DISTINCT date FROM commodity_daily
 UNION SELECT DISTINCT date FROM realm_daily
) dates WHERE d < current_date - 1 ORDER BY d DESC;
SQL
)
printf '%s\n' "$days"
seal_batch() {
  local day n=0
  while IFS= read -r day; do
    [[ -n "$day" ]] || continue
    space 5
    hist seal "$day"
    inspect_space
    n=$((n+1))
    if (( n >= $1 )); then break; fi
  done <<< "$days"
  hist verify
  dbsql <<'SQL'
SELECT source,count(*),sum(rows) FROM history_files GROUP BY source ORDER BY source;
SQL
}
seal_batch 1
```

Check query equality, readiness, lock waits, WAL and elapsed time. Recompute
`days` before each subsequent `seal_batch 3`. Stop on any error. The writer
compares reconstructed and original rows in both directions under a write
lock. Five seconds limits lock acquisition only. A timeout rolls back that
source. Retry the same date after investigating. Keep all files, including
unreferenced ones, until readers and backup retention have been reconciled.

## Reclaim PostgreSQL space

Recheck that the eligible date list is empty, the verified counts reconcile
and the original pair remains recoverable. Ordinary deletes leave reusable
pages. Schedule an API interruption for physical rewriting. Check long
transactions first. Take only one exclusive lock at a time. Increase the
scratch allowance if the remaining live heap, indexes and temporary sorts
exceed it. Never rewrite the full database.

```bash
hist verify
for table in commodity_snapshots realm_history_blocks realm_daily realm_snapshots commodity_daily; do
  space 5
  printf "SET lock_timeout = '5s';\nVACUUM (FULL, ANALYZE) %s;\n" "$table" | dbsql
  inspect_space
done
hist verify
```

## Legacy archives and activation

Inventory both gzip and manifest files. Reconcile any missing, duplicate
or overlapping days first. Process one pair as a pilot, then the remaining
reviewed pairs in short windows. Each conversion validates the original
hash and count, reconstructs exact SQL fields and leaves both inputs in place.
Repeating the identical conversion returns zero. Keep a record of successful
paths, counts and catalog hashes for retirement.

```bash
inventory=$(dc exec -T backend sh -ec 'for f in /archives/*.ndjson.gz; do
  test -f "$f" || continue
  test -f "$f.json"
  echo "$f"
done')
files=$inventory
printf '%s\n' "$files"
convert_batch() {
  local f n=0
  while IFS= read -r f; do
    [[ -n "$f" ]] || continue
    space 5
    hist convert "$f"
    n=$((n+1))
    if (( n >= $1 )); then break; fi
  done <<< "$files"
  hist verify
  inspect_space
}
convert_batch 1
```

For the next window, select a reviewed range from the original list, e.g.
`files=$(printf '%s\n' "$inventory" | sed -n '2,6p')`.
Run `convert_batch 5`. Verify catalog totals
against the manifest inventory and compare charts again. Confirm the
production environment source persists `INDEXED_HISTORY=true` before release
of the deployment hold. A shell export alone lasts only for this session.

```bash
space 6
docker compose --profile backup run --rm --no-deps db-backup
space 2
```

Restore this second matching pair on a **separate recovery host** with
PostgreSQL 16.16 tools, the new backend, Bun 1.4.4 and frozen dependencies.
Use a fresh empty localhost database with a matching owner, a new archive
directory, an unprivileged recovery account and no production environment
files. Run in the isolated backend directory. Leave the scheduler stopped.

```bash
set -euo pipefail
: "${PAIR_DIR:?set directory with matching backup files}"
: "${STAMP:?set exact pair timestamp}"
export DATABASE_URL=postgresql://127.0.0.1/copper_history_recovery_test
export HISTORY_ARCHIVE_DIR="$PWD/recovery-$STAMP"
export INDEXED_HISTORY=false BLIZZARD_CLIENT_ID=offline BLIZZARD_CLIENT_SECRET=offline
mkdir -m 700 "$HISTORY_ARCHIVE_DIR"
pg_restore --exit-on-error -d "$DATABASE_URL" "$PAIR_DIR/wowtools-$STAMP.dump"
tar -xf "$PAIR_DIR/price-history-$STAMP.tar" -C "$HISTORY_ARCHIVE_DIR"
catalog() {
  psql -XAt -v ON_ERROR_STOP=1 "$DATABASE_URL" -c \
    'SELECT source,day,rows,digest,latest FROM history_files ORDER BY source,day'
}
bun run indexed-history verify
before=$(catalog)
day=$(psql -XAt -v ON_ERROR_STOP=1 "$DATABASE_URL" -c \
  'SELECT day FROM history_files GROUP BY day HAVING count(*)=4 ORDER BY day DESC LIMIT 1')
test -n "$day"
bun run indexed-history restore "$day"
bun run indexed-history seal "$day"
bun run indexed-history verify
test "$before" = "$(catalog)"
```

Check a recent mutable observation, a historical chart and recipe. Keep the
originals until this succeeds and the redundant copy has been checked.
Require explicit retirement approval for the exact converted gzip and
manifest pairs. Exclude unconverted files, orphans and all indexed files.
Retaining old gzip files also retains their full cost in every archive tar.
After retirement, rotate to a smaller verified pair before releasing old
backup space according to policy.

```bash
space 5
export INDEXED_HISTORY=true
dc up -d --no-deps --wait backend
dc exec -T backend sh -ec 'test "$INDEXED_HISTORY" = true'
hist verify
inspect_space
```

Observe startup maintenance and the next refresh. Check new writes, public
readiness, recipe prices, raw and daily charts and the next automatic seal.
If the post-backup space gate cannot be met, leave automatic conversion off
until the coordinator allocates room.

## Stop or roll back

Persist `INDEXED_HISTORY=false`, export it and recreate the new backend
with `dc up -d --no-deps --wait backend`. This keeps all published dates
readable. For a damaged file recover the exact cataloged bytes from a
verified matching pair before retrying. To reopen a day, stop writers and
check expansion space for raw observations, indexes and WAL first.

```bash
: "${DAY:?set a reviewed UTC date}"
dc stop backend
dc run --rm --no-deps backend bun run indexed-history restore "$DAY"
dc run --rm --no-deps backend bun run indexed-history verify
dc up -d --no-deps --wait backend
```

Reopening uses one transaction, preserves IDs and leaves other dates and
new mutable writes untouched. A rerun restores zero records. Foreign keys
and collisions fail closed. Restoring legacy months as raw SQL can exceed
the original database size. Budget that separately. Keep the new reader
until every required date has been restored. A full rollback from an old
pair requires separate recovery and reconciliation of all later writes.
