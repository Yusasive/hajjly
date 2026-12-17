-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "body" TEXT,
ADD COLUMN     "essential" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "eventId" TEXT,
ADD COLUMN     "fallbackFor" UUID,
ADD COLUMN     "subject" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "notificationChannels" TEXT[] DEFAULT ARRAY['EMAIL', 'SMS', 'WHATSAPP']::TEXT[];

-- CreateIndex
CREATE INDEX "Notification_providerRef_idx" ON "Notification"("providerRef");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_eventId_userId_templateKey_channel_key" ON "Notification"("eventId", "userId", "templateKey", "channel");

