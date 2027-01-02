-- CreateTable
CREATE TABLE "read_back" (
    "organizationId" TEXT NOT NULL,
    "transaction" TEXT NOT NULL DEFAULT (pg_current_xact_id())::text,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "read_back_pkey" PRIMARY KEY ("organizationId")
);

-- AddForeignKey
ALTER TABLE "read_back" ADD CONSTRAINT "read_back_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A download of a business is read back into a new, empty one. Its records arrive as they were: an issued
-- invoice is issued, and a text has its old versions. The rules that guard each step of daily work would
-- refuse that, so they rest, but only while one transaction lasts that an owner started in an empty business.
-- Every other rule stays: the limits of each column, the links within one business, and who sees what.

-- Runs with the rights of the person, who is an owner and sees every record. Nobody fills the same business twice.
CREATE FUNCTION business_is_empty() RETURNS boolean
  LANGUAGE plpgsql STABLE
  SET search_path = public, pg_temp
  AS $$
DECLARE
  name text;
  found boolean;
BEGIN
  FOREACH name IN ARRAY ARRAY['company', 'contact', 'deal', 'task', 'note', 'money_lock', 'invoice', 'expense', 'content', 'site', 'file', 'document',
    'campaign', 'post', 'plan', 'supplier', 'purchase', 'purchase_budget', 'automation', 'offer', 'recurring_invoice', 'read_back'] LOOP
    EXECUTE format('SELECT EXISTS (SELECT FROM %I WHERE "organizationId" = current_organization_id())', name) INTO found;
    IF found THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END
$$;

ALTER TABLE "read_back" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "read_back" FORCE ROW LEVEL SECURITY;
-- The server cannot name the transaction. The database writes down the one that is running.
GRANT SELECT, INSERT ("organizationId") ON "read_back" TO ai4smes_app;
CREATE POLICY "own business" ON "read_back" FOR SELECT TO ai4smes_app USING ("organizationId" = current_organization_id());
CREATE POLICY "an owner begins in an empty business" ON "read_back" FOR INSERT TO ai4smes_app
  WITH CHECK (
    "organizationId" = current_organization_id()
    AND EXISTS (SELECT FROM "member" m WHERE m."organizationId" = current_organization_id() AND m."userId" = current_setting('app.actor_id', true) AND m."role" = 'owner')
    AND business_is_empty()
  );

-- Whether this transaction is reading a download back into the current business. The start time counts too,
-- because a database that was moved to another server counts its transactions from the beginning again.
CREATE FUNCTION reading_back() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT EXISTS (SELECT FROM "read_back" WHERE "organizationId" = current_organization_id() AND "transaction" = pg_current_xact_id_if_assigned()::text AND "createdAt" = now())
  $$;

-- Each trigger on a record that a download contains rests meanwhile. A test finds a new one without this.
DO $$
DECLARE
  one record;
  definition text;
BEGIN
  FOR one IN
    SELECT t.oid FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND NOT t.tgisinternal AND c.relname NOT IN ('organization', 'member', 'invitation')
  LOOP
    definition := replace(pg_get_triggerdef(one.oid), 'CREATE TRIGGER', 'CREATE OR REPLACE TRIGGER');
    IF definition ~ ' WHEN \(' THEN
      definition := regexp_replace(definition, ' WHEN \((.*)\) EXECUTE FUNCTION ', ' WHEN (NOT reading_back() AND (\1)) EXECUTE FUNCTION ');
    ELSE
      definition := replace(definition, ' EXECUTE FUNCTION ', ' WHEN (NOT reading_back()) EXECUTE FUNCTION ');
    END IF;
    EXECUTE definition;
  END LOOP;
END $$;

-- The new business takes over the country and currency.
GRANT UPDATE ("countryCode", "currency") ON "organization" TO ai4smes_app;
CREATE POLICY "reading back" ON "organization" FOR UPDATE TO ai4smes_app
  USING ("id" = current_organization_id() AND reading_back()) WITH CHECK ("id" = current_organization_id());

-- Old versions of a text arrive with their dates.
GRANT INSERT ("id", "createdAt") ON "content_version" TO ai4smes_app;
CREATE POLICY "reading back" ON "content_version" FOR INSERT TO ai4smes_app
  WITH CHECK ("organizationId" = current_organization_id() AND reading_back());

-- Other people added some of the documents.
ALTER POLICY "adding needs a role" ON "document"
  WITH CHECK ((SELECT may_write()) AND ("createdById" = current_setting('app.actor_id', true) OR reading_back()));
