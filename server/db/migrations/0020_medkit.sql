-- Medicine drawer map (tab «Аптечка», Vasyl + Nadia). Purely additive: two new tables, no change to existing ones.
-- Shared by the household, so no user_id. Seeded with the drawer from Vasyl's photo (2026-12-18); edit in the tab.
CREATE TABLE "med_spots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"col" integer NOT NULL,
	"pos" integer NOT NULL,
	"name" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "med_spots_col" CHECK ("med_spots"."col" between 1 and 3),
	CONSTRAINT "med_spots_pos" CHECK ("med_spots"."pos" between 1 and 50),
	CONSTRAINT "med_spots_name" CHECK (length("med_spots"."name") between 1 and 60)
);--> statement-breakpoint
CREATE TABLE "med_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"spot_id" uuid NOT NULL REFERENCES "med_spots"("id") ON DELETE RESTRICT,
	"name" text NOT NULL,
	"purpose" text,
	"expires_on" date,
	"note" text,
	"added_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "med_items_name" CHECK (length("med_items"."name") between 1 and 80),
	CONSTRAINT "med_items_text" CHECK (("med_items"."purpose" is null or length("med_items"."purpose") <= 120) and ("med_items"."note" is null or length("med_items"."note") <= 300))
);--> statement-breakpoint
CREATE INDEX "med_items_spot_idx" ON "med_items" USING btree ("spot_id");--> statement-breakpoint
INSERT INTO "med_spots" ("col", "pos", "name") VALUES
	(1, 1, 'Живот'),
	(1, 2, 'Витамины'),
	(1, 3, 'Горло'),
	(2, 1, 'Мышечный спазм'),
	(2, 2, 'Варикоз'),
	(2, 3, 'Аллергия'),
	(2, 4, 'Воспаление'),
	(3, 1, 'Бинты и мази для мышц'),
	(3, 2, 'Пластыри и промывание носа'),
	(3, 3, 'Витамины, добавки и для горла (бутылки)');--> statement-breakpoint
INSERT INTO "med_items" ("spot_id", "name", "purpose", "added_by")
SELECT s."id", v.name, v.purpose, 'owner'
FROM (VALUES
	(1, 2, 'Gold Omega (Olimp)', 'омега-3'),
	(1, 3, 'Rutinoscorbin', 'витамин C с рутином'),
	(2, 1, 'NaCl 0.9% ампулы', 'физраствор, для носа'),
	(2, 3, 'Clatra Allergy 20 мг', 'от аллергии (биластин)'),
	(3, 1, 'Эластичный бинт', NULL),
	(3, 2, 'Пластыри Hansaplast', NULL),
	(3, 2, 'Бутылка для промывания носа', 'промывание носа')
) AS v(col, pos, name, purpose)
JOIN "med_spots" s ON s."col" = v.col AND s."pos" = v.pos;
