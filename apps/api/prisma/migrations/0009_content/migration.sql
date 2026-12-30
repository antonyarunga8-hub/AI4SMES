-- CreateTable
CREATE TABLE "content" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "summary" TEXT,
    "body" TEXT NOT NULL DEFAULT '',
    "category" TEXT,
    "tags" TEXT[],
    "searchTitle" TEXT,
    "searchDescription" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "statusNote" TEXT,
    "decidedById" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "importKey" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "content_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_version" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "contentId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "summary" TEXT,
    "body" TEXT NOT NULL,
    "category" TEXT,
    "tags" TEXT[],
    "searchTitle" TEXT,
    "searchDescription" TEXT,
    "savedById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_version_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "content_organizationId_kind_updatedAt_idx" ON "content"("organizationId", "kind", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "content_organizationId_id_key" ON "content"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "content_organizationId_slug_key" ON "content"("organizationId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "content_organizationId_importKey_key" ON "content"("organizationId", "importKey");

-- CreateIndex
CREATE UNIQUE INDEX "content_version_organizationId_contentId_number_key" ON "content_version"("organizationId", "contentId", "number");

-- AddForeignKey
ALTER TABLE "content" ADD CONSTRAINT "content_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_version" ADD CONSTRAINT "content_version_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_version" ADD CONSTRAINT "content_version_organizationId_contentId_fkey" FOREIGN KEY ("organizationId", "contentId") REFERENCES "content"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One more role, for the people who decide about content.
ALTER TABLE "member" DROP CONSTRAINT "member_role_known",
  ADD CONSTRAINT "member_role_known" CHECK ("role" IN ('owner', 'admin', 'sales_manager', 'finance_manager', 'marketing_manager', 'member', 'viewer'));
ALTER TABLE "invitation" DROP CONSTRAINT "invitation_role_known",
  ADD CONSTRAINT "invitation_role_known" CHECK ("role" IN ('owner', 'admin', 'sales_manager', 'finance_manager', 'marketing_manager', 'member', 'viewer'));

-- Rules Prisma cannot describe.
ALTER TABLE "content" ADD CONSTRAINT "content_kind_known" CHECK ("kind" IN ('page', 'article', 'question'));
ALTER TABLE "content" ADD CONSTRAINT "content_status_known" CHECK ("status" IN ('draft', 'review', 'approved'));
ALTER TABLE "content" ADD CONSTRAINT "content_title_length" CHECK (length("title") BETWEEN 1 AND 200);
ALTER TABLE "content" ADD CONSTRAINT "content_address" CHECK (("slug" IS NULL) = ("kind" = 'question'));
ALTER TABLE "content" ADD CONSTRAINT "content_decided_is_complete" CHECK ("status" = 'draft' OR "body" <> '');

-- Nobody may delete content or change its history.
GRANT SELECT, INSERT, UPDATE ON "content" TO ai4smes_app;
GRANT SELECT ON "content_version" TO ai4smes_app;
GRANT INSERT ("organizationId", "contentId", "number", "title", "slug", "summary", "body", "category", "tags", "searchTitle", "searchDescription", "savedById") ON "content_version" TO ai4smes_app;

ALTER TABLE "content" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "content" FORCE ROW LEVEL SECURITY;
ALTER TABLE "content_version" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "content_version" FORCE ROW LEVEL SECURITY;
CREATE POLICY "own business" ON "content" TO ai4smes_app
  USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id());
CREATE POLICY "adding needs a role" ON "content" AS RESTRICTIVE FOR INSERT TO ai4smes_app WITH CHECK ((SELECT may_write()));
CREATE POLICY "changing needs a role" ON "content" AS RESTRICTIVE FOR UPDATE TO ai4smes_app USING (true) WITH CHECK ((SELECT may_write()));
CREATE POLICY "own business" ON "content_version" FOR SELECT TO ai4smes_app USING ("organizationId" = current_organization_id());
-- Only the current version fits. The trigger below has always saved it already, so nobody can slip in another.
CREATE POLICY "only the current version" ON "content_version" FOR INSERT TO ai4smes_app
  WITH CHECK ("organizationId" = current_organization_id() AND "number" = (SELECT c."version" FROM "content" c WHERE c."organizationId" = "content_version"."organizationId" AND c."id" = "contentId"));

CREATE FUNCTION may_manage_content() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT EXISTS (
      SELECT FROM "member"
      WHERE "organizationId" = current_organization_id() AND "userId" = current_setting('app.actor_id', true) AND "role" IN ('owner', 'admin', 'marketing_manager')
    )
  $$;

-- An approval belongs to the text that was read. Any other text is a draft again.
CREATE FUNCTION protect_content() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."version" := 1;
    NEW."status" := 'draft';
    RETURN NEW;
  END IF;
  IF NEW."kind" <> OLD."kind" THEN
    RAISE EXCEPTION 'the kind of content cannot change' USING ERRCODE = 'check_violation', CONSTRAINT = 'content_kind_is_final';
  END IF;
  IF (NEW."title", NEW."slug", NEW."summary", NEW."body", NEW."category", NEW."tags", NEW."searchTitle", NEW."searchDescription")
    IS DISTINCT FROM (OLD."title", OLD."slug", OLD."summary", OLD."body", OLD."category", OLD."tags", OLD."searchTitle", OLD."searchDescription") THEN
    NEW."version" := OLD."version" + 1;
    NEW."status" := 'draft';
  ELSE
    NEW."version" := OLD."version";
    IF NEW."status" <> OLD."status" AND 'approved' IN (NEW."status", OLD."status") AND NOT may_manage_content() THEN
      RAISE EXCEPTION 'this role cannot decide about content' USING ERRCODE = 'check_violation', CONSTRAINT = 'content_decision_needs_a_role';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "protect_content" BEFORE INSERT OR UPDATE ON "content"
  FOR EACH ROW EXECUTE FUNCTION protect_content();

-- Every text that was ever saved can be read again.
CREATE FUNCTION save_version() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."version" <> OLD."version" THEN
    INSERT INTO "content_version" ("organizationId", "contentId", "number", "title", "slug", "summary", "body", "category", "tags", "searchTitle", "searchDescription", "savedById")
    VALUES (NEW."organizationId", NEW."id", NEW."version", NEW."title", NEW."slug", NEW."summary", NEW."body", NEW."category", NEW."tags", NEW."searchTitle", NEW."searchDescription", NULLIF(current_setting('app.actor_id', true), ''));
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER "save_version" AFTER INSERT OR UPDATE ON "content"
  FOR EACH ROW EXECUTE FUNCTION save_version();

-- The activity log also covers content.
CREATE OR REPLACE FUNCTION log_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  actor text := NULLIF(current_setting('app.actor_id', true), '');
  item jsonb := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
  business text := CASE WHEN TG_TABLE_NAME = 'organization' THEN item->>'id' ELSE item->>'organizationId' END;
  -- A membership is recorded under the person's id, which still means something after they leave.
  subject text := CASE WHEN TG_TABLE_NAME = 'member' THEN item->>'userId' ELSE coalesce(item->>'id', item->>'organizationId') END;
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

CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "content" FOR EACH ROW EXECUTE FUNCTION log_change();
