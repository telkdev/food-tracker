-- Food planned ahead (MCP plan_food, Today → planned rows with "eaten"). Purely additive: one new table.
-- Planned rows never count in day totals; "eaten" logs an ordinary entry and deletes the plan row.
CREATE TABLE "planned_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"meal" "meal" NOT NULL,
	"name" text NOT NULL,
	"grams" numeric(7, 1) NOT NULL,
	"product_id" uuid,
	"per100" jsonb NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "planned_items_grams" CHECK ("planned_items"."grams" > 0 and "planned_items"."grams" <= 5000)
);--> statement-breakpoint
ALTER TABLE "planned_items" ADD CONSTRAINT "planned_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "planned_items_user_date_idx" ON "planned_items" USING btree ("user_id","date");
