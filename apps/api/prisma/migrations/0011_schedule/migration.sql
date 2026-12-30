-- AlterTable
ALTER TABLE "content" ADD COLUMN     "publishAt" TIMESTAMPTZ,
ADD COLUMN     "publishById" TEXT;

-- CreateIndex
CREATE INDEX "content_publishAt_idx" ON "content"("publishAt");

-- Rules Prisma cannot describe.

-- The clock belongs to no business. It sees only approved texts whose time has come, on open websites.
CREATE POLICY "due" ON "content" FOR SELECT TO ai4smes_app
  USING (current_organization_id() IS NULL AND "publishAt" <= now() AND "organizationId" IN (SELECT s."organizationId" FROM "site" s WHERE s."online"));

-- An approval belongs to the text that was read, and so does a planned time.
CREATE OR REPLACE FUNCTION protect_content() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."version" := 1;
    NEW."status" := 'draft';
    NEW."publishAt" := NULL;
    NEW."publishById" := NULL;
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
  -- Only an approved text can wait for its time. Any other change to it ends the plan.
  IF NEW."status" <> 'approved' OR NEW."archivedAt" IS NOT NULL THEN
    IF NEW."publishAt" IS DISTINCT FROM OLD."publishAt" AND NEW."publishAt" IS NOT NULL THEN
      RAISE EXCEPTION 'only an approved text can be planned' USING ERRCODE = 'check_violation', CONSTRAINT = 'content_plan_needs_approval';
    END IF;
    NEW."publishAt" := NULL;
  ELSIF NEW."publishAt" IS DISTINCT FROM OLD."publishAt" AND NOT may_manage_content() THEN
    RAISE EXCEPTION 'this role cannot plan content' USING ERRCODE = 'check_violation', CONSTRAINT = 'content_plan_needs_a_role';
  END IF;
  NEW."publishById" := CASE
    WHEN NEW."publishAt" IS NULL THEN NULL
    WHEN NEW."publishAt" IS DISTINCT FROM OLD."publishAt" THEN NULLIF(current_setting('app.actor_id', true), '')
    ELSE OLD."publishById"
  END;
  RETURN NEW;
END
$$;

-- Whatever puts a text online also ends its plan.
CREATE FUNCTION end_plan() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  UPDATE "content" SET "publishAt" = NULL WHERE "organizationId" = NEW."organizationId" AND "id" = NEW."contentId" AND "publishAt" IS NOT NULL;
  RETURN NULL;
END
$$;

CREATE TRIGGER "end_plan" AFTER INSERT OR UPDATE ON "publication" FOR EACH ROW EXECUTE FUNCTION end_plan();

-- The activity log also covers plans.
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
    -- A plan that ends because the text is online now is not worth an entry of its own.
    IF TG_TABLE_NAME = 'content' AND changed <@ ARRAY['publishAt', 'publishById'] AND item->>'publishAt' IS NULL THEN
      -- Apart from the line above, because the login account also writes to this log and may not read publications.
      IF EXISTS (SELECT FROM "publication" p WHERE p."contentId" = (item->>'id')::uuid AND p."number" = (item->>'version')::int) THEN
        RETURN NULL;
      END IF;
    END IF;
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
    WHEN TG_TABLE_NAME = 'content' AND 'publishAt' = ANY (changed) AND NOT 'version' = ANY (changed)
      THEN CASE WHEN item->>'publishAt' IS NULL THEN 'unscheduled' ELSE 'scheduled' END
    ELSE 'updated'
  END;

  INSERT INTO "audit_event" ("organizationId", "actorType", "actorId", "action", "entityType", "entityId", "changedFields")
  VALUES (business, CASE WHEN actor IS NULL THEN 'system' ELSE 'user' END::"actorType", actor, TG_TABLE_NAME || '.' || what, TG_TABLE_NAME, subject, changed);
  RETURN NULL;
END
$$;
