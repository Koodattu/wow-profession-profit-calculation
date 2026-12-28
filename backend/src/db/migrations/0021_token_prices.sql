CREATE TABLE "token_prices" (
	"region_id" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"price" bigint NOT NULL,
	CONSTRAINT "token_prices_region_id_observed_at_pk" PRIMARY KEY("region_id","observed_at")
);
