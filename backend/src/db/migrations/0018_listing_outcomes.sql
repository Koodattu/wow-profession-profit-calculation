CREATE TABLE "auction_clock" (
	"region_id" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"newest_id" bigint NOT NULL,
	CONSTRAINT "auction_clock_region_id_observed_at_pk" PRIMARY KEY("region_id","observed_at")
);
--> statement-breakpoint
CREATE TABLE "commodity_listings" (
	"region_id" text PRIMARY KEY NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"listings" "bytea" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "listing_outcomes" (
	"region_id" text NOT NULL,
	"day" date NOT NULL,
	"item_id" integer NOT NULL,
	"version" integer NOT NULL,
	"sold" bigint NOT NULL,
	"expired" bigint NOT NULL,
	"cancelled" bigint NOT NULL,
	"sold_value" bigint NOT NULL,
	"sold_hours" double precision NOT NULL,
	"sold_aged" bigint NOT NULL,
	CONSTRAINT "listing_outcomes_region_id_day_item_id_version_pk" PRIMARY KEY("region_id","day","item_id","version")
);
--> statement-breakpoint
CREATE TABLE "market_days" (
	"region_id" text NOT NULL,
	"day" date NOT NULL,
	"market" text NOT NULL,
	"samples" integer NOT NULL,
	"item_ids" integer[] NOT NULL,
	"prices" double precision[] NOT NULL,
	"quantities" real[] NOT NULL,
	"moved" real[],
	CONSTRAINT "market_days_region_id_market_day_pk" PRIMARY KEY("region_id","market","day")
);
