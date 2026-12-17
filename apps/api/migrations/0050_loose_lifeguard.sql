CREATE TABLE "floor_layout_books" (
	"venue_id" text PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"layouts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"schedules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"changed_by" text DEFAULT '' NOT NULL,
	"undo" jsonb
);
--> statement-breakpoint
CREATE TABLE "floor_layout_choices" (
	"venue_id" text NOT NULL,
	"id" text NOT NULL,
	"layout_id" text,
	"changes" jsonb,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"chosen_by" text NOT NULL,
	"made_at" timestamp with time zone NOT NULL,
	CONSTRAINT "floor_layout_choices_venue_id_id_pk" PRIMARY KEY("venue_id","id"),
	CONSTRAINT "floor_layout_choices_span" CHECK ("floor_layout_choices"."ends_at" IS NULL OR "floor_layout_choices"."ends_at" > "floor_layout_choices"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "layout_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "floor_layout_books" ADD CONSTRAINT "floor_layout_books_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "floor_layout_choices" ADD CONSTRAINT "floor_layout_choices_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE no action ON UPDATE no action;