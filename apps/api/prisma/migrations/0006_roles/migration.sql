-- Two more roles: a sales manager, and a viewer who can change nothing.
ALTER TABLE "member" DROP CONSTRAINT "member_role_known",
  ADD CONSTRAINT "member_role_known" CHECK ("role" IN ('owner', 'admin', 'sales_manager', 'member', 'viewer'));
ALTER TABLE "invitation" DROP CONSTRAINT "invitation_role_known",
  ADD CONSTRAINT "invitation_role_known" CHECK ("role" IN ('owner', 'admin', 'sales_manager', 'member', 'viewer'));

-- The server checks this first. The database refuses it too, even if the server forgets.
CREATE FUNCTION may_write() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT EXISTS (
      SELECT FROM "member"
      WHERE "organizationId" = current_organization_id() AND "userId" = current_setting('app.actor_id', true) AND "role" <> 'viewer'
    )
  $$;

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['company', 'contact', 'deal', 'task', 'note'] LOOP
    EXECUTE format('CREATE POLICY "adding needs a role" ON %I AS RESTRICTIVE FOR INSERT TO ai4smes_app WITH CHECK ((SELECT may_write()))', name);
    EXECUTE format('CREATE POLICY "changing needs a role" ON %I AS RESTRICTIVE FOR UPDATE TO ai4smes_app USING (true) WITH CHECK ((SELECT may_write()))', name);
  END LOOP;
END $$;
