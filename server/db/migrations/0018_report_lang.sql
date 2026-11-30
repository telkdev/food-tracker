-- Coach report language, separate from the UI language. Additive; everyone starts on Ukrainian (Vasyl, 2026-11-30).
ALTER TABLE "settings" ADD COLUMN "report_lang" text DEFAULT 'uk' NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_report_lang" CHECK ("settings"."report_lang" in ('uk', 'ru', 'en'));
