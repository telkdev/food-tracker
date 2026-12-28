-- Named portions of a product ("1 яйцо" = 55 g, "моя горсть" = 30 g): quick buttons when logging, MCP set_portion.
-- Purely additive: one new table. Deleting the product deletes its portions.
CREATE TABLE "product_portions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"product_id" uuid NOT NULL,
	"name" text NOT NULL,
	"grams" numeric(7, 1) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_portions_grams" CHECK ("product_portions"."grams" between 1 and 5000),
	CONSTRAINT "product_portions_name" CHECK (char_length("product_portions"."name") between 1 and 40)
);--> statement-breakpoint
ALTER TABLE "product_portions" ADD CONSTRAINT "product_portions_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_portions_user_idx" ON "product_portions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_portions_product_name_unique" ON "product_portions" USING btree ("product_id",lower("name"));
