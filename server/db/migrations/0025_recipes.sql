-- Home recipes by the weight of the cooked pot (MCP save_recipe, Products → recipe). Purely additive: one new table.
-- The dish is an ordinary product (per-100 g computed from the ingredients and the cooked weight); this row keeps the
-- ingredients so a new batch only needs the new cooked weight. Deleting the product deletes its recipe.
CREATE TABLE "recipes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"product_id" uuid NOT NULL,
	"cooked_grams" numeric(7, 1) NOT NULL,
	"items" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipes_product_unique" UNIQUE("product_id"),
	CONSTRAINT "recipes_cooked_grams" CHECK ("recipes"."cooked_grams" between 20 and 30000)
);--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipes_user_idx" ON "recipes" USING btree ("user_id");
