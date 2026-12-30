-- CreateTable
CREATE TABLE "site" (
    "organizationId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "language" TEXT NOT NULL,
    "online" BOOLEAN NOT NULL DEFAULT false,
    "homeId" UUID,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "publication" (
    "contentId" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "summary" TEXT,
    "body" TEXT NOT NULL,
    "category" TEXT,
    "tags" TEXT[],
    "searchTitle" TEXT,
    "searchDescription" TEXT,
    "publishedById" TEXT,
    "firstPublishedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "publication_pkey" PRIMARY KEY ("contentId")
);

-- CreateIndex
CREATE UNIQUE INDEX "site_address_key" ON "site"("address");

-- CreateIndex
CREATE INDEX "publication_organizationId_kind_firstPublishedAt_idx" ON "publication"("organizationId", "kind", "firstPublishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "publication_organizationId_contentId_key" ON "publication"("organizationId", "contentId");

-- CreateIndex
CREATE UNIQUE INDEX "publication_organizationId_slug_key" ON "publication"("organizationId", "slug");

-- AddForeignKey
ALTER TABLE "site" ADD CONSTRAINT "site_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site" ADD CONSTRAINT "site_organizationId_homeId_fkey" FOREIGN KEY ("organizationId", "homeId") REFERENCES "content"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publication" ADD CONSTRAINT "publication_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publication" ADD CONSTRAINT "publication_organizationId_contentId_fkey" FOREIGN KEY ("organizationId", "contentId") REFERENCES "content"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot describe.
ALTER TABLE "site" ADD CONSTRAINT "site_address_format" CHECK ("address" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("address") BETWEEN 3 AND 50);
ALTER TABLE "site" ADD CONSTRAINT "site_name_length" CHECK (length("name") BETWEEN 1 AND 100);

-- Taking a text offline deletes only its public copy. The text and its versions stay.
GRANT SELECT, INSERT, UPDATE ON "site" TO ai4smes_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "publication" TO ai4smes_app;

ALTER TABLE "site" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "site" FORCE ROW LEVEL SECURITY;
ALTER TABLE "publication" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "publication" FORCE ROW LEVEL SECURITY;
DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['site', 'publication'] LOOP
    EXECUTE format('CREATE POLICY "own business" ON %I TO ai4smes_app
      USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id())', name);
    EXECUTE format('CREATE POLICY "adding needs a role" ON %I AS RESTRICTIVE FOR INSERT TO ai4smes_app WITH CHECK ((SELECT may_manage_content()))', name);
    EXECUTE format('CREATE POLICY "changing needs a role" ON %I AS RESTRICTIVE FOR UPDATE TO ai4smes_app USING (true) WITH CHECK ((SELECT may_manage_content()))', name);
    EXECUTE format('CREATE POLICY "deleting needs a role" ON %I AS RESTRICTIVE FOR DELETE TO ai4smes_app USING ((SELECT may_manage_content()))', name);
  END LOOP;
END $$;
-- A visitor has chosen no business. All they can read is what open websites have published.
CREATE POLICY "visitors" ON "site" FOR SELECT TO ai4smes_app USING (current_organization_id() IS NULL AND "online");
CREATE POLICY "visitors" ON "publication" FOR SELECT TO ai4smes_app
  USING (current_organization_id() IS NULL AND "organizationId" IN (SELECT s."organizationId" FROM "site" s WHERE s."online"));

-- The public copy always comes from an approved text, whatever the server sends.
CREATE FUNCTION copy_approved_text() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  source "content";
BEGIN
  SELECT * INTO source FROM "content"
    WHERE "organizationId" = NEW."organizationId" AND "id" = NEW."contentId" AND "status" = 'approved' AND "archivedAt" IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'only an approved text can be published' USING ERRCODE = 'check_violation', CONSTRAINT = 'publication_needs_approval';
  END IF;
  NEW."number" := source."version";
  NEW."kind" := source."kind";
  NEW."title" := source."title";
  NEW."slug" := source."slug";
  NEW."summary" := source."summary";
  NEW."body" := source."body";
  NEW."category" := source."category";
  NEW."tags" := source."tags";
  NEW."searchTitle" := source."searchTitle";
  NEW."searchDescription" := source."searchDescription";
  NEW."publishedById" := NULLIF(current_setting('app.actor_id', true), '');
  NEW."publishedAt" := now();
  NEW."firstPublishedAt" := CASE WHEN TG_OP = 'UPDATE' THEN OLD."firstPublishedAt" ELSE now() END;
  RETURN NEW;
END
$$;

CREATE TRIGGER "copy_approved_text" BEFORE INSERT OR UPDATE ON "publication"
  FOR EACH ROW EXECUTE FUNCTION copy_approved_text();

-- The activity log also covers the website.
CREATE OR REPLACE FUNCTION log_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  actor text := NULLIF(current_setting('app.actor_id', true), '');
  item jsonb := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
  business text := CASE WHEN TG_TABLE_NAME = 'organization' THEN item->>'id' ELSE item->>'organizationId' END;
  -- A membership is recorded under the person's id, which still means something after they leave.
  subject text := CASE WHEN TG_TABLE_NAME = 'member' THEN item->>'userId' WHEN TG_TABLE_NAME = 'publication' THEN item->>'contentId' ELSE coalesce(item->>'id', item->>'organizationId') END;
  changed text[] := '{}';
  what text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT coalesce(array_agg(n.key ORDER BY n.key), '{}') INTO changed
      FROM jsonb_each(to_jsonb(NEW)) n WHERE n.key <> 'updatedAt' AND n.value IS DISTINCT FROM to_jsonb(OLD) -> n.key;
    -- A payment and an issued invoice are recorded themselves, not what follows from them.
    IF changed <@ ARRAY['paidMinor', 'nextNumber'] THEN RETURN NULL; END IF;
  END IF;

  what := CASE
    WHEN TG_TABLE_NAME = 'member' AND TG_OP = 'INSERT' THEN 'joined'
    WHEN TG_TABLE_NAME = 'member' AND TG_OP = 'DELETE' THEN CASE WHEN actor = subject THEN 'left' ELSE 'removed' END
    WHEN TG_TABLE_NAME = 'invitation' AND 'status' = ANY (changed) THEN item->>'status'
    WHEN TG_TABLE_NAME = 'publication' THEN CASE TG_OP WHEN 'DELETE' THEN 'withdrawn' ELSE 'published' END
    WHEN TG_TABLE_NAME = 'site' AND 'online' = ANY (changed) THEN CASE WHEN (item->>'online')::boolean THEN 'opened' ELSE 'closed' END
    WHEN TG_OP = 'INSERT' THEN 'created'
    WHEN TG_OP = 'DELETE' THEN 'deleted'
    WHEN 'archivedAt' = ANY (changed) THEN CASE WHEN item->>'archivedAt' IS NULL THEN 'restored' ELSE 'archived' END
    WHEN TG_TABLE_NAME = 'deal' AND 'stage' = ANY (changed) THEN 'moved'
    WHEN TG_TABLE_NAME = 'task' AND 'doneAt' = ANY (changed) THEN CASE WHEN item->>'doneAt' IS NULL THEN 'reopened' ELSE 'completed' END
    WHEN 'issuedAt' = ANY (changed) THEN 'issued'
    WHEN 'voidedAt' = ANY (changed) THEN CASE WHEN item->>'issuedAt' IS NULL THEN 'discarded' ELSE 'voided' END
    WHEN 'cancelledAt' = ANY (changed) THEN 'cancelled'
    -- A changed text is a draft again, so only a decision on its own counts here.
    WHEN TG_TABLE_NAME = 'content' AND 'status' = ANY (changed) AND NOT 'version' = ANY (changed)
      THEN CASE item->>'status' WHEN 'review' THEN 'submitted' WHEN 'approved' THEN 'approved' ELSE 'returned' END
    ELSE 'updated'
  END;

  INSERT INTO "audit_event" ("organizationId", "actorType", "actorId", "action", "entityType", "entityId", "changedFields")
  VALUES (business, CASE WHEN actor IS NULL THEN 'system' ELSE 'user' END::"actorType", actor, TG_TABLE_NAME || '.' || what, TG_TABLE_NAME, subject, changed);
  RETURN NULL;
END
$$;

CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "site" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE OR DELETE ON "publication" FOR EACH ROW EXECUTE FUNCTION log_change();
