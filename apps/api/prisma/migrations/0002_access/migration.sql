-- Two accounts for the running server. Setup gives them passwords; they cannot log in until then.
--   ai4smes_login: used only by the login library
--   ai4smes_app:   used by everything else, one business at a time
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ai4smes_login') THEN CREATE ROLE ai4smes_login NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ai4smes_app') THEN CREATE ROLE ai4smes_app NOLOGIN; END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO ai4smes_login, ai4smes_app;

-- Nobody may delete a business. That waits for tested backups and an agreed policy.
GRANT SELECT, INSERT, UPDATE ON "organization" TO ai4smes_login;
GRANT SELECT, INSERT, UPDATE, DELETE ON "user", "session", "account", "verification", "member", "invitation" TO ai4smes_login;

GRANT SELECT ON "organization", "member" TO ai4smes_app;
GRANT SELECT ("id", "name", "email", "image") ON "user" TO ai4smes_app;

-- The activity log can be added to, never changed. The database sets the id and time itself.
GRANT INSERT ("organizationId", "actorType", "actorId", "action", "entityType", "entityId", "changedFields") ON "audit_event" TO ai4smes_login, ai4smes_app;
GRANT SELECT ON "audit_event" TO ai4smes_app;

-- The business the current request works for. Empty means none, so no rows match.
CREATE FUNCTION current_organization_id() RETURNS text
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.organization_id', true), '') $$;

-- Every table is closed unless a policy below opens it.
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user" FORCE ROW LEVEL SECURITY;
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "session" FORCE ROW LEVEL SECURITY;
ALTER TABLE "account" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "account" FORCE ROW LEVEL SECURITY;
ALTER TABLE "verification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "verification" FORCE ROW LEVEL SECURITY;
ALTER TABLE "organization" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization" FORCE ROW LEVEL SECURITY;
ALTER TABLE "member" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member" FORCE ROW LEVEL SECURITY;
ALTER TABLE "invitation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invitation" FORCE ROW LEVEL SECURITY;
ALTER TABLE "audit_event" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_event" FORCE ROW LEVEL SECURITY;

CREATE POLICY "login" ON "user" TO ai4smes_login USING (true) WITH CHECK (true);
CREATE POLICY "login" ON "session" TO ai4smes_login USING (true) WITH CHECK (true);
CREATE POLICY "login" ON "account" TO ai4smes_login USING (true) WITH CHECK (true);
CREATE POLICY "login" ON "verification" TO ai4smes_login USING (true) WITH CHECK (true);
CREATE POLICY "login" ON "organization" TO ai4smes_login USING (true) WITH CHECK (true);
CREATE POLICY "login" ON "member" TO ai4smes_login USING (true) WITH CHECK (true);
CREATE POLICY "login" ON "invitation" TO ai4smes_login USING (true) WITH CHECK (true);
CREATE POLICY "login" ON "audit_event" FOR INSERT TO ai4smes_login WITH CHECK (true);

CREATE POLICY "own business" ON "organization" FOR SELECT TO ai4smes_app
  USING ("id" = current_organization_id());
CREATE POLICY "own business" ON "member" FOR SELECT TO ai4smes_app
  USING ("organizationId" = current_organization_id());
CREATE POLICY "own business" ON "user" FOR SELECT TO ai4smes_app
  USING (EXISTS (SELECT FROM "member" WHERE "member"."userId" = "user"."id" AND "member"."organizationId" = current_organization_id()));
CREATE POLICY "own business" ON "audit_event" TO ai4smes_app
  USING ("organizationId" = current_organization_id())
  WITH CHECK ("organizationId" = current_organization_id());
