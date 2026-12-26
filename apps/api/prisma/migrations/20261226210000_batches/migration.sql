-- CreateTable
CREATE TABLE "Batch" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "finalPaymentAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Cohort" ADD COLUMN "batchId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "Batch_name_key" ON "Batch"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Batch_month_key" ON "Batch"("month");

-- CreateIndex
CREATE INDEX "Cohort_batchId_idx" ON "Cohort"("batchId");

-- AddForeignKey
ALTER TABLE "Cohort" ADD CONSTRAINT "Cohort_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
