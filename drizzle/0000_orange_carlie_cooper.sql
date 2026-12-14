CREATE TABLE IF NOT EXISTS "media_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"original_name" text NOT NULL,
	"ext" text NOT NULL,
	"kind" text NOT NULL,
	"mime" text,
	"size" bigint NOT NULL,
	"received_bytes" bigint DEFAULT 0 NOT NULL,
	"sha256" text,
	"storage_path" text NOT NULL,
	"status" text DEFAULT 'uploading' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"force_mode" text,
	"delivery_method" text,
	"telegram_message_id" bigint,
	"delivered_at" timestamp with time zone,
	"purged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"short_id" text NOT NULL,
	"name" text,
	"caption" text,
	"origin" text,
	"ip_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "submissions_short_id_unique" UNIQUE("short_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_files_queue_idx" ON "media_files" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_files_submission_idx" ON "media_files" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_files_sha_idx" ON "media_files" USING btree ("sha256");