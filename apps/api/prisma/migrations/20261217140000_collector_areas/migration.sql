-- Which pincodes each collector covers. A collector without rows covers the whole laboratory, as before.
CREATE TABLE "collector_areas" (
    "collectorId" UUID NOT NULL,
    "pincode" TEXT NOT NULL,

    CONSTRAINT "collector_areas_pkey" PRIMARY KEY ("collectorId","pincode")
);
CREATE INDEX "collector_areas_pincode_idx" ON "collector_areas"("pincode");
ALTER TABLE "collector_areas" ADD CONSTRAINT "collector_areas_collectorId_fkey" FOREIGN KEY ("collectorId") REFERENCES "sample_collectors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "collector_areas" ADD CONSTRAINT "collector_areas_pincode_fkey" FOREIGN KEY ("pincode") REFERENCES "service_areas"("pincode") ON DELETE CASCADE ON UPDATE CASCADE;
