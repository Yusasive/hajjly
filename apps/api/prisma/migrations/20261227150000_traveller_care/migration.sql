-- AlterTable
ALTER TABLE "Booking" ADD COLUMN "waitingSince" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "TripFeedback" ADD COLUMN "contactMe" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN "closeRequestedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SiteNotice" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "endedById" UUID,

    CONSTRAINT "SiteNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PauseAlert" (
    "noticeId" UUID NOT NULL,
    "userId" UUID NOT NULL,

    CONSTRAINT "PauseAlert_pkey" PRIMARY KEY ("noticeId","userId")
);

-- CreateTable
CREATE TABLE "Complaint" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "userId" UUID NOT NULL,
    "bookingId" UUID,
    "about" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "wanted" TEXT,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "answer" TEXT,
    "answeredById" UUID,
    "answeredAt" TIMESTAMP(3),
    "reviewAskedAt" TIMESTAMP(3),
    "reviewReason" TEXT,
    "reviewAnswer" TEXT,
    "reviewAnsweredById" UUID,
    "reviewAnsweredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Complaint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UrgentCase" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "where" TEXT NOT NULL,
    "wantsWoman" BOOLEAN NOT NULL DEFAULT false,
    "askedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "takenById" UUID,
    "takenAt" TIMESTAMP(3),
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "closeNote" TEXT,

    CONSTRAINT "UrgentCase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SiteNotice_endedAt_idx" ON "SiteNotice"("endedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Complaint_number_key" ON "Complaint"("number");

-- CreateIndex
CREATE INDEX "Complaint_userId_idx" ON "Complaint"("userId");

-- CreateIndex
CREATE INDEX "Complaint_dueAt_idx" ON "Complaint"("dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "UrgentCase_requestId_key" ON "UrgentCase"("requestId");

-- CreateIndex
CREATE INDEX "UrgentCase_bookingId_idx" ON "UrgentCase"("bookingId");

-- CreateIndex
CREATE INDEX "UrgentCase_closedAt_idx" ON "UrgentCase"("closedAt");

-- CreateIndex
CREATE INDEX "Booking_cohortId_waitingSince_idx" ON "Booking"("cohortId", "waitingSince");

-- AddForeignKey
ALTER TABLE "PauseAlert" ADD CONSTRAINT "PauseAlert_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "SiteNotice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UrgentCase" ADD CONSTRAINT "UrgentCase_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Only one pause at a time, so its length is never counted twice.
CREATE UNIQUE INDEX "SiteNotice_one_pause" ON "SiteNotice"("kind") WHERE "kind" = 'PAYMENT_PAUSE' AND "endedAt" IS NULL;
