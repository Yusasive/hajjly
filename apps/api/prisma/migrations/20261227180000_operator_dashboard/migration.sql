-- Additive zero-downtime migration for the Operator Dashboard refactor.

-- User: operator team role
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "operatorRole" TEXT;

-- Operator: business profile, bank display info, licence file, agreement acceptance
ALTER TABLE "Operator" ADD COLUMN IF NOT EXISTS "licenceFileKey" TEXT;
ALTER TABLE "Operator" ADD COLUMN IF NOT EXISTS "city" TEXT;
ALTER TABLE "Operator" ADD COLUMN IF NOT EXISTS "about" TEXT;
ALTER TABLE "Operator" ADD COLUMN IF NOT EXISTS "bankName" TEXT;
ALTER TABLE "Operator" ADD COLUMN IF NOT EXISTS "bankAccountLast4" TEXT;
ALTER TABLE "Operator" ADD COLUMN IF NOT EXISTS "agreementAcceptedAt" TIMESTAMP(3);
ALTER TABLE "Operator" ADD COLUMN IF NOT EXISTS "agreementAcceptedById" UUID;

-- Package: structured trip details
ALTER TABLE "Package" ADD COLUMN IF NOT EXISTS "originCity" TEXT;
ALTER TABLE "Package" ADD COLUMN IF NOT EXISTS "airline" TEXT;
ALTER TABLE "Package" ADD COLUMN IF NOT EXISTS "madinahHotel" TEXT;
ALTER TABLE "Package" ADD COLUMN IF NOT EXISTS "madinahNights" INTEGER;
ALTER TABLE "Package" ADD COLUMN IF NOT EXISTS "makkahHotel" TEXT;
ALTER TABLE "Package" ADD COLUMN IF NOT EXISTS "makkahNights" INTEGER;

-- Cohort: origin city, post-cancellation checklist, post-trip improvement note
ALTER TABLE "Cohort" ADD COLUMN IF NOT EXISTS "originCity" TEXT;
ALTER TABLE "Cohort" ADD COLUMN IF NOT EXISTS "cancellationChecklist" JSONB;
ALTER TABLE "Cohort" ADD COLUMN IF NOT EXISTS "improvementNote" TEXT;

-- CohortRoom
CREATE TABLE IF NOT EXISTS "CohortRoom" (
    "id" UUID NOT NULL,
    "cohortId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "floor" TEXT,
    "capacity" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CohortRoom_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CohortRoom_cohortId_idx" ON "CohortRoom"("cohortId");
DO $$ BEGIN
  ALTER TABLE "CohortRoom" ADD CONSTRAINT "CohortRoom_cohortId_fkey" FOREIGN KEY ("cohortId") REFERENCES "Cohort"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Booking: room assignment & cancellation costs
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "roomId" UUID;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "cancellationCosts" JSONB;
DO $$ BEGIN
  ALTER TABLE "Booking" ADD CONSTRAINT "Booking_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "CohortRoom"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CohortBroadcast
CREATE TABLE IF NOT EXISTS "CohortBroadcast" (
    "id" UUID NOT NULL,
    "cohortId" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "translatePerLanguage" BOOLEAN NOT NULL DEFAULT true,
    "voiceFileKey" TEXT,
    "recipientCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CohortBroadcast_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CohortBroadcast_cohortId_createdAt_idx" ON "CohortBroadcast"("cohortId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "CohortBroadcast" ADD CONSTRAINT "CohortBroadcast_cohortId_fkey" FOREIGN KEY ("cohortId") REFERENCES "Cohort"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- TripCheckpoint
CREATE TABLE IF NOT EXISTS "TripCheckpoint" (
    "id" UUID NOT NULL,
    "cohortId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "checkpoint" TEXT NOT NULL,
    "checkedInAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedById" UUID NOT NULL,
    CONSTRAINT "TripCheckpoint_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TripCheckpoint_cohortId_checkpoint_bookingId_key" ON "TripCheckpoint"("cohortId", "checkpoint", "bookingId");
CREATE INDEX IF NOT EXISTS "TripCheckpoint_cohortId_checkpoint_idx" ON "TripCheckpoint"("cohortId", "checkpoint");
DO $$ BEGIN
  ALTER TABLE "TripCheckpoint" ADD CONSTRAINT "TripCheckpoint_cohortId_fkey" FOREIGN KEY ("cohortId") REFERENCES "Cohort"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "TripCheckpoint" ADD CONSTRAINT "TripCheckpoint_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- SupportThread: operator-scoped threads
ALTER TABLE "SupportThread" ADD COLUMN IF NOT EXISTS "operatorId" UUID;
CREATE INDEX IF NOT EXISTS "SupportThread_operatorId_idx" ON "SupportThread"("operatorId");
DO $$ BEGIN
  ALTER TABLE "SupportThread" ADD CONSTRAINT "SupportThread_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
