-- Google Health export (Settings → Google Health). Purely additive: two new tables, nothing else touched.
-- google_links: one row per user who connected Google; the refresh token is AES-GCM encrypted with NUXT_APP_SECRET.
CREATE TABLE "google_links" (
	"user_id" text PRIMARY KEY NOT NULL,
	"refresh_token_enc" text NOT NULL,
	"scope" text NOT NULL,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_sync_at" timestamp with time zone,
	"last_error" text,
	"last_error_at" timestamp with time zone
);--> statement-breakpoint
-- google_sync: which Google data point mirrors which diary row (food entry or water log), with a hash of what was sent.
CREATE TABLE "google_sync" (
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"local_id" uuid NOT NULL,
	"date" date NOT NULL,
	"remote_name" text NOT NULL,
	"hash" text NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "google_sync_pkey" PRIMARY KEY("user_id","kind","local_id"),
	CONSTRAINT "google_sync_kind" CHECK ("google_sync"."kind" in ('food', 'water'))
);--> statement-breakpoint
CREATE INDEX "google_sync_user_date_idx" ON "google_sync" USING btree ("user_id","date");
