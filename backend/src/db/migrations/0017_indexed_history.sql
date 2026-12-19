CREATE TABLE "history_files" (
	"source" text NOT NULL,
	"day" date NOT NULL,
	"digest" text NOT NULL,
	"rows" integer NOT NULL,
	"latest" jsonb NOT NULL,
	CONSTRAINT "history_files_source_day_pk" PRIMARY KEY("source","day")
);
--> statement-breakpoint
-- Reopen sealed dates before importing late observations. Guard once per
-- statement, including updates from rollup upserts and legacy realm packing.
CREATE FUNCTION guard_indexed_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target text := CASE WHEN TG_TABLE_NAME = 'realm_history_blocks' THEN 'realm_snapshots' ELSE TG_TABLE_NAME END;
  summary text := CASE target
    WHEN 'commodity_snapshots' THEN 'commodity_daily'
    WHEN 'realm_snapshots' THEN 'realm_daily'
    ELSE target END;
  is_sealed boolean;
BEGIN
  IF NOT EXISTS (SELECT FROM history_files WHERE source IN (target, summary)) THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME = 'realm_history_blocks' THEN
    SELECT EXISTS (SELECT FROM incoming i JOIN history_files f ON f.source IN (target, summary) AND f.day = i.day) INTO is_sealed;
  ELSIF TG_TABLE_NAME IN ('commodity_daily','realm_daily') THEN
    SELECT EXISTS (SELECT FROM incoming i JOIN history_files f ON f.source IN (target, summary) AND f.day = i.date) INTO is_sealed;
  ELSE
    SELECT EXISTS (SELECT FROM incoming i JOIN history_files f
      ON f.source IN (target, summary) AND f.day = (i.snapshot_time AT TIME ZONE 'UTC')::date) INTO is_sealed;
  END IF;
  IF is_sealed THEN RAISE EXCEPTION 'Restore indexed history before writing a sealed day of %', target; END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_indexed_insert AFTER INSERT ON commodity_snapshots
REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION guard_indexed_history();
--> statement-breakpoint
CREATE TRIGGER guard_indexed_update AFTER UPDATE ON commodity_snapshots
REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION guard_indexed_history();
--> statement-breakpoint
CREATE TRIGGER guard_indexed_insert AFTER INSERT ON realm_snapshots
REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION guard_indexed_history();
--> statement-breakpoint
CREATE TRIGGER guard_indexed_update AFTER UPDATE ON realm_snapshots
REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION guard_indexed_history();
--> statement-breakpoint
CREATE TRIGGER guard_indexed_insert AFTER INSERT ON realm_history_blocks
REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION guard_indexed_history();
--> statement-breakpoint
CREATE TRIGGER guard_indexed_update AFTER UPDATE ON realm_history_blocks
REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION guard_indexed_history();
--> statement-breakpoint
CREATE TRIGGER guard_indexed_insert AFTER INSERT ON commodity_daily
REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION guard_indexed_history();
--> statement-breakpoint
CREATE TRIGGER guard_indexed_update AFTER UPDATE ON commodity_daily
REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION guard_indexed_history();
--> statement-breakpoint
CREATE TRIGGER guard_indexed_insert AFTER INSERT ON realm_daily
REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION guard_indexed_history();
--> statement-breakpoint
CREATE TRIGGER guard_indexed_update AFTER UPDATE ON realm_daily
REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION guard_indexed_history();
