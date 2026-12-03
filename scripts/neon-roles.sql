-- Least-privilege role for the running app. Run ONCE in the Neon SQL Editor,
-- AFTER `npm run db:migrate`, while connected as the owner (neondb_owner).
-- 1. Replace CHANGE_ME with a long random password (e.g. from your password manager).
-- 2. Build the app's DATABASE_URL with crm_app and that password.

CREATE ROLE crm_app WITH LOGIN PASSWORD 'CHANGE_ME';

GRANT CONNECT ON DATABASE neondb TO crm_app;
GRANT USAGE ON SCHEMA public TO crm_app;

-- Read/write on the app's tables, nothing structural (no CREATE, ALTER, DROP).
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO crm_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app;

-- The audit log is append-only for the app: insert and read only.
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM crm_app;

-- The app never needs the migrations bookkeeping.
REVOKE ALL ON ALL TABLES IN SCHEMA drizzle FROM crm_app;

-- Tables added by future migrations get the same grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO crm_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO crm_app;
-- After a future migration adds tables, re-run:  REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM crm_app;
