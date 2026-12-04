-- Run once per environment by the platform owner (not by Prisma migrations),
-- after migrations. Creates the least-privilege role the api and worker use.
-- Migrations run as the owner role; the application never does.
--
--   psql "$OWNER_DATABASE_URL" -v app_password="'...'" -f prisma/sql/app-role.sql

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hajjly_app') THEN
    CREATE ROLE hajjly_app LOGIN;
  END IF;
END $$;

ALTER ROLE hajjly_app PASSWORD :app_password;

GRANT USAGE ON SCHEMA public TO hajjly_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO hajjly_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO hajjly_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hajjly_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO hajjly_app;

-- TRD 4.4: the audit log is insert and read only for the application.
REVOKE UPDATE, DELETE, TRUNCATE ON "AuditLog" FROM hajjly_app;
