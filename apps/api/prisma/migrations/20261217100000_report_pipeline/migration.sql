-- A second person checks every report before the customer sees it.
ALTER TYPE "ReportStatus" ADD VALUE 'IN_REVIEW' BEFORE 'PUBLISHED';
ALTER TABLE "lab_reports" ADD COLUMN "enteredById" UUID, ADD COLUMN "submittedById" UUID, ADD COLUMN "submittedAt" TIMESTAMP(3), ADD COLUMN "verifiedById" UUID, ADD COLUMN "reviewNote" TEXT, ADD COLUMN "urgent" BOOLEAN NOT NULL DEFAULT false;
-- Promised report time, cold box readings and the printed copy.
ALTER TABLE "bookings" ADD COLUMN "reportDueAt" TIMESTAMP(3), ADD COLUMN "boxId" TEXT, ADD COLUMN "boxTempCollected" DOUBLE PRECISION, ADD COLUMN "boxTempReceived" DOUBLE PRECISION, ADD COLUMN "boxNote" TEXT, ADD COLUMN "printFee" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "printSentAt" TIMESTAMP(3), ADD COLUMN "printTracking" TEXT;
-- One person can leave a booking that has several.
ALTER TABLE "booking_items" ADD COLUMN "cancelledAt" TIMESTAMP(3);
-- One free call per report. A cancelled call can be booked again.
ALTER TABLE "consultations" ADD COLUMN "freeForReportId" UUID;
CREATE UNIQUE INDEX "consultations_free_report_key" ON "consultations"("freeForReportId") WHERE "freeForReportId" IS NOT NULL AND "status" <> 'CANCELLED';
