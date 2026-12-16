-- Only a confirmed email can be used to recover an account.
ALTER TABLE "users" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);
-- Wrong visit codes are counted per booking, so the code cannot be guessed.
ALTER TABLE "bookings" ADD COLUMN "collectionAttempts" INTEGER NOT NULL DEFAULT 0;
-- Row triggers do not see TRUNCATE.
CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON "audit_logs" FOR EACH STATEMENT EXECUTE FUNCTION audit_is_append_only();
