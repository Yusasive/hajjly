-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "carriedFeeMinor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "carriedMinor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "fullyPaidAt" TIMESTAMP(3),
ADD COLUMN     "missedDueAt" TIMESTAMP(3),
ADD COLUMN     "moveConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "movedFromId" UUID;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "chargeMinor" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mfaRecovery" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "Instalment" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "hajjlyFeeMinor" BIGINT NOT NULL,
    "paidAt" TIMESTAMP(3),
    "paymentId" UUID,
    "remindedDays" INTEGER NOT NULL DEFAULT 99,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Instalment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeRequest" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "instalmentId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "payBy" TIMESTAMP(3) NOT NULL,
    "approved" BOOLEAN,
    "note" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TripFeedback" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "guide" INTEGER NOT NULL,
    "hotels" INTEGER NOT NULL,
    "transport" INTEGER NOT NULL,
    "hajjly" INTEGER NOT NULL,
    "comment" TEXT,
    "mayShare" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TripFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Instalment_paidAt_dueAt_idx" ON "Instalment"("paidAt", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "Instalment_bookingId_sequence_key" ON "Instalment"("bookingId", "sequence");

-- CreateIndex
CREATE INDEX "TimeRequest_bookingId_createdAt_idx" ON "TimeRequest"("bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "TimeRequest_decidedAt_idx" ON "TimeRequest"("decidedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TripFeedback_bookingId_key" ON "TripFeedback"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_movedFromId_key" ON "Booking"("movedFromId");

-- AddForeignKey
ALTER TABLE "Instalment" ADD CONSTRAINT "Instalment_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Instalment" ADD CONSTRAINT "Instalment_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeRequest" ADD CONSTRAINT "TimeRequest_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripFeedback" ADD CONSTRAINT "TripFeedback_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Guards Prisma cannot express
ALTER TABLE "Instalment" ADD CONSTRAINT "instalment_amounts_valid" CHECK ("amountMinor" > 0 AND "hajjlyFeeMinor" >= 0 AND "hajjlyFeeMinor" <= "amountMinor");
ALTER TABLE "Payment" ADD CONSTRAINT "payment_charge_valid" CHECK ("chargeMinor" >= 0);
ALTER TABLE "TripFeedback" ADD CONSTRAINT "feedback_scores_valid" CHECK (guide BETWEEN 1 AND 5 AND hotels BETWEEN 1 AND 5 AND transport BETWEEN 1 AND 5 AND hajjly BETWEEN 1 AND 5);
CREATE UNIQUE INDEX "time_request_one_per_instalment" ON "TimeRequest" ("instalmentId");

-- Everyone who paid before instalments existed paid in full
UPDATE "Booking" SET "fullyPaidAt" = "paidAt" WHERE "paidAt" IS NOT NULL;
