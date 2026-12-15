-- AlterTable
ALTER TABLE "Refund" ALTER COLUMN "initiatedById" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Refund_status_createdAt_idx" ON "Refund"("status", "createdAt");
