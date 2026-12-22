-- Vasyl, 2026-12-22: label where an entry's grams came from, next to `source` (where the per-100 g values came from),
-- so a guessed weight and guessed values are told apart. Additive: one nullable column, old entries stay NULL (unknown).
ALTER TABLE "entries" ADD COLUMN IF NOT EXISTS "grams_basis" text;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_grams_basis" CHECK ("grams_basis" IS NULL OR "grams_basis" IN ('weighed', 'package', 'pieces', 'eyeball'));
