-- Booking references: HJL-<year>-<6 digits>, from one sequence so they never collide (TRD 4.3).
CREATE SEQUENCE IF NOT EXISTS booking_reference_seq START 1;

-- The hold sweeper scans HELD bookings past their expiry (TRD 6.2); the existing
-- (status, holdExpiresAt) index serves it. Applications are reviewed by status.
CREATE INDEX IF NOT EXISTS "Application_status_createdAt_idx" ON "Application" (status, "createdAt");
