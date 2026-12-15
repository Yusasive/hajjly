-- Separate migration: Postgres cannot use an enum value added in the same transaction.
ALTER TABLE "Document" ALTER COLUMN "status" SET DEFAULT 'UPLOADING';

-- One current document per checklist item (TRD 8.1). Older uploads are superseded,
-- unfinished uploads and deleted files do not count. Declared here because Prisma
-- cannot express partial indexes.
CREATE UNIQUE INDEX IF NOT EXISTS "Document_current_per_type"
  ON "Document" ("bookingId", type)
  WHERE "supersededAt" IS NULL AND status NOT IN ('UPLOADING', 'DELETED');
