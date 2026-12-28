-- Food category set by hand (Vasyl, 2026-12-22: auto + manual labels). Additive, nullable: null = guessed from the name.
ALTER TABLE "products" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category" CHECK ("products"."category" in ('healthy', 'regular', 'fastfood', 'junk', 'sweet', 'processed'));--> statement-breakpoint
ALTER TABLE "entries" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_category" CHECK ("entries"."category" in ('healthy', 'regular', 'fastfood', 'junk', 'sweet', 'processed'));
