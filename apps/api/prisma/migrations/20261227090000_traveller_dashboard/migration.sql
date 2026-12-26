
-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "choiceDueAt" TIMESTAMP(3),
ADD COLUMN     "claimEmail" TEXT,
ADD COLUMN     "groupChoice" TEXT,
ADD COLUMN     "keepTogether" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "managerId" UUID,
ADD COLUMN     "packing" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "relation" TEXT,
ADD COLUMN     "spentMinor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "visaCostMinor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "visaRetryAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Cohort" ADD COLUMN     "tripInfo" JSONB,
ADD COLUMN     "womensInviteUrl" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "linkId" UUID,
ADD COLUMN     "payerName" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "nextOfKin" TEXT,
ADD COLUMN     "preferences" JSONB,
ADD COLUMN     "whatsapp" TEXT;

-- CreateTable
CREATE TABLE "PaymentLink" (
    "id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "bookingId" UUID NOT NULL,
    "instalmentId" UUID NOT NULL,
    "forName" TEXT NOT NULL,
    "note" TEXT,
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TravellerNeeds" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "data" TEXT NOT NULL,
    "reply" TEXT,
    "room" TEXT,
    "arranged" BOOLEAN NOT NULL DEFAULT false,
    "repliedById" UUID,
    "repliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TravellerNeeds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupHello" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupHello_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentLink_token_key" ON "PaymentLink"("token");

-- CreateIndex
CREATE INDEX "PaymentLink_bookingId_idx" ON "PaymentLink"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "TravellerNeeds_bookingId_key" ON "TravellerNeeds"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupHello_bookingId_key" ON "GroupHello"("bookingId");

-- CreateIndex
CREATE INDEX "Booking_managerId_idx" ON "Booking"("managerId");

-- CreateIndex
CREATE INDEX "Booking_claimEmail_idx" ON "Booking"("claimEmail");

-- CreateIndex
CREATE INDEX "Booking_choiceDueAt_idx" ON "Booking"("choiceDueAt");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "PaymentLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentLink" ADD CONSTRAINT "PaymentLink_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TravellerNeeds" ADD CONSTRAINT "TravellerNeeds_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupHello" ADD CONSTRAINT "GroupHello_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

