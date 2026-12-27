-- Additive zero-downtime migration for the Super Admin Dashboard refactor.

-- Operator: payout pause & pending bank change verification
ALTER TABLE "Operator" ADD COLUMN IF NOT EXISTS "payoutsPausedAt" TIMESTAMP(3);
ALTER TABLE "Operator" ADD COLUMN IF NOT EXISTS "payoutsPauseReason" TEXT;
ALTER TABLE "Operator" ADD COLUMN IF NOT EXISTS "pendingBank" JSONB;

-- PlatformRule
CREATE TABLE IF NOT EXISTS "PlatformRule" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PlatformRule_key_key" ON "PlatformRule"("key");

-- BankDispute
CREATE TABLE IF NOT EXISTS "BankDispute" (
    "id" UUID NOT NULL,
    "bookingId" UUID,
    "paymentId" UUID,
    "traveller" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "evidence" JSONB,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BankDispute_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BankDispute_status_dueAt_idx" ON "BankDispute"("status", "dueAt");

-- TwoPersonApproval
CREATE TABLE IF NOT EXISTS "TwoPersonApproval" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "requestedById" UUID NOT NULL,
    "approvedById" UUID,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "note" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TwoPersonApproval_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "TwoPersonApproval_status_createdAt_idx" ON "TwoPersonApproval"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "TwoPersonApproval_requestedById_idx" ON "TwoPersonApproval"("requestedById");

-- BreakGlassGrant
CREATE TABLE IF NOT EXISTS "BreakGlassGrant" (
    "id" UUID NOT NULL,
    "adminId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BreakGlassGrant_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BreakGlassGrant_adminId_bookingId_expiresAt_idx" ON "BreakGlassGrant"("adminId", "bookingId", "expiresAt");
