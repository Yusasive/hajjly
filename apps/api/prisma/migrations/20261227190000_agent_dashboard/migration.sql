-- Additive zero-downtime migration for the Agent Dashboard refactor.

-- User: agent profile & onboarding
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "staffLanguages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "workingHours" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "coverAgentId" UUID;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "onboardingChecklist" JSONB;

-- Message: internal team-only notes
ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "internal" BOOLEAN NOT NULL DEFAULT false;

-- UrgentCase: incident checklist & log
ALTER TABLE "UrgentCase" ADD COLUMN IF NOT EXISTS "steps" JSONB;
ALTER TABLE "UrgentCase" ADD COLUMN IF NOT EXISTS "log" JSONB;

-- BookingNote
CREATE TABLE IF NOT EXISTS "BookingNote" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BookingNote_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BookingNote_bookingId_createdAt_idx" ON "BookingNote"("bookingId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "BookingNote" ADD CONSTRAINT "BookingNote_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AdminEscalation
CREATE TABLE IF NOT EXISTS "AdminEscalation" (
    "id" UUID NOT NULL,
    "bookingId" UUID,
    "requestedById" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "decidedById" UUID,
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdminEscalation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AdminEscalation_status_createdAt_idx" ON "AdminEscalation"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "AdminEscalation_requestedById_idx" ON "AdminEscalation"("requestedById");
DO $$ BEGIN
  ALTER TABLE "AdminEscalation" ADD CONSTRAINT "AdminEscalation_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- StaffTask
CREATE TABLE IF NOT EXISTS "StaffTask" (
    "id" UUID NOT NULL,
    "assigneeId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "bookingId" UUID,
    "title" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3),
    "outcome" TEXT,
    "outcomeNote" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StaffTask_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "StaffTask_assigneeId_completedAt_idx" ON "StaffTask"("assigneeId", "completedAt");
DO $$ BEGIN
  ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- WorryReport
CREATE TABLE IF NOT EXISTS "WorryReport" (
    "id" UUID NOT NULL,
    "reporterId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "about" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "aboutAdmin" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorryReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "WorryReport_reporterId_createdAt_idx" ON "WorryReport"("reporterId", "createdAt");

-- AnswerGuideEntry
CREATE TABLE IF NOT EXISTS "AnswerGuideEntry" (
    "id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "checkedBy" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AnswerGuideEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AnswerGuideEntry_category_idx" ON "AnswerGuideEntry"("category");
