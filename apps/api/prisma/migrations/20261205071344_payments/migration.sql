-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "termsMarkdownSnapshot" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "customerEmail" TEXT,
ADD COLUMN     "receiptFileKey" TEXT;

-- Existing bookings get the terms text of their package at the version they recorded.
UPDATE "Booking" b SET "termsMarkdownSnapshot" = p."termsMarkdown"
FROM "Cohort" c JOIN "Package" p ON p.id = c."packageId"
WHERE c.id = b."cohortId" AND b."termsMarkdownSnapshot" IS NULL;

-- Receipt numbers: HJL-RCT-<year>-<6 digits> (TRD 7.4).
CREATE SEQUENCE IF NOT EXISTS receipt_number_seq START 1;
