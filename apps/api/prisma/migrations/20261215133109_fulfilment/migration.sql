-- AlterEnum
ALTER TYPE "DocumentStatus" ADD VALUE 'UPLOADING';

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "operatorDecidedAt" TIMESTAMP(3),
ADD COLUMN     "operatorDecidedById" UUID,
ADD COLUMN     "operatorDecision" TEXT,
ADD COLUMN     "operatorDecisionReason" TEXT;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "fileName" TEXT,
ADD COLUMN     "formData" TEXT,
ADD COLUMN     "scannedAt" TIMESTAMP(3),
ADD COLUMN     "supersededAt" TIMESTAMP(3),
ADD COLUMN     "uploadId" TEXT,
ALTER COLUMN "mimeType" DROP NOT NULL,
ALTER COLUMN "sizeBytes" DROP NOT NULL,
ALTER COLUMN "sha256" DROP NOT NULL;

-- AlterTable
ALTER TABLE "StageEvent" ADD COLUMN     "fromStage" "Stage",
ALTER COLUMN "changedById" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Booking_currentStage_idx" ON "Booking"("currentStage");

-- CreateIndex
CREATE INDEX "Document_status_createdAt_idx" ON "Document"("status", "createdAt");

-- CreateIndex
CREATE INDEX "StageEvent_bookingId_createdAt_idx" ON "StageEvent"("bookingId", "createdAt");
