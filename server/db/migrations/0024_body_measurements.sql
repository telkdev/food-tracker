-- Body measurements (Week → Замеры, MCP log_measurement). Purely additive: one new table, nothing else touched.
-- One value per user, local day and site; a second one the same day replaces it.
CREATE TABLE "body_measurements" (
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"site" text NOT NULL,
	"cm" numeric(5, 1) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "body_measurements_pkey" PRIMARY KEY("user_id","date","site"),
	CONSTRAINT "body_measurements_site" CHECK ("body_measurements"."site" in ('waist', 'hips', 'chest', 'neck', 'arm', 'thigh')),
	CONSTRAINT "body_measurements_cm_range" CHECK ("body_measurements"."cm" between 15 and 250)
);
