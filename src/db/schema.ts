import { bigint, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** One visitor "send" action (a batch of files + optional name/caption). */
export const submissions = pgTable("submissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Human friendly id shown in Telegram, e.g. GT26-7K3QX9 */
  shortId: text("short_id").notNull().unique(),
  name: text("name"),
  caption: text("caption"),
  /** Public origin the visitor used; used to build signed download links. */
  origin: text("origin"),
  ipHash: text("ip_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One uploaded photo/video. This table doubles as the delivery queue:
 * status = uploading -> processing -> queued -> sending -> sent | failed
 * (plus duplicate | rejected | abandoned).
 */
export const mediaFiles = pgTable(
  "media_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id").notNull(),
    originalName: text("original_name").notNull(),
    ext: text("ext").notNull(),
    kind: text("kind").notNull(), // photo | video
    mime: text("mime"),
    size: bigint("size", { mode: "number" }).notNull(),
    receivedBytes: bigint("received_bytes", { mode: "number" }).notNull().default(0),
    sha256: text("sha256"),
    storagePath: text("storage_path").notNull(), // relative to STORAGE_DIR
    status: text("status").notNull().default("uploading"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    /** null | single (no album) | document (send as document) */
    forceMode: text("force_mode"),
    /** direct | link */
    deliveryMethod: text("delivery_method"),
    telegramMessageId: bigint("telegram_message_id", { mode: "number" }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("media_files_queue_idx").on(t.status, t.nextAttemptAt),
    index("media_files_submission_idx").on(t.submissionId),
    index("media_files_sha_idx").on(t.sha256),
  ],
);

export type MediaFile = typeof mediaFiles.$inferSelect;
export type Submission = typeof submissions.$inferSelect;
