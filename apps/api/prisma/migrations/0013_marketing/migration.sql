-- CreateTable
CREATE TABLE "campaign" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "objective" TEXT,
    "audience" TEXT,
    "startsOn" DATE,
    "endsOn" DATE,
    "ownerId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "post" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "callToAction" TEXT,
    "hashtags" TEXT,
    "audience" TEXT,
    "direction" TEXT,
    "plannedOn" DATE,
    "plannedTime" CHAR(5),
    "dueOn" DATE,
    "assigneeId" TEXT,
    "campaignId" UUID,
    "planId" UUID,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "statusNote" TEXT,
    "decidedById" TEXT,
    "postedOn" DATE,
    "postedLink" TEXT,
    "postedById" TEXT,
    "importKey" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "themes" TEXT[],
    "objectives" TEXT[],
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "plan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "campaign_organizationId_name_idx" ON "campaign"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_organizationId_id_key" ON "campaign"("organizationId", "id");

-- CreateIndex
CREATE INDEX "post_organizationId_plannedOn_idx" ON "post"("organizationId", "plannedOn");

-- CreateIndex
CREATE INDEX "post_organizationId_campaignId_idx" ON "post"("organizationId", "campaignId");

-- CreateIndex
CREATE INDEX "post_organizationId_planId_idx" ON "post"("organizationId", "planId");

-- CreateIndex
CREATE UNIQUE INDEX "post_organizationId_importKey_key" ON "post"("organizationId", "importKey");

-- CreateIndex
CREATE INDEX "plan_organizationId_startsOn_idx" ON "plan"("organizationId", "startsOn");

-- CreateIndex
CREATE UNIQUE INDEX "plan_organizationId_id_key" ON "plan"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post" ADD CONSTRAINT "post_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post" ADD CONSTRAINT "post_organizationId_campaignId_fkey" FOREIGN KEY ("organizationId", "campaignId") REFERENCES "campaign"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post" ADD CONSTRAINT "post_organizationId_planId_fkey" FOREIGN KEY ("organizationId", "planId") REFERENCES "plan"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan" ADD CONSTRAINT "plan_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot describe.
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_name_length" CHECK (length("name") BETWEEN 1 AND 200);
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_days" CHECK ("endsOn" >= "startsOn");
ALTER TABLE "post" ADD CONSTRAINT "post_name_length" CHECK (length("name") BETWEEN 1 AND 200);
ALTER TABLE "post" ADD CONSTRAINT "post_status" CHECK ("status" IN ('draft', 'review', 'approved', 'posted'));
ALTER TABLE "post" ADD CONSTRAINT "post_time" CHECK ("plannedTime" IS NULL OR ("plannedOn" IS NOT NULL AND "plannedTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'));
ALTER TABLE "post" ADD CONSTRAINT "post_posted" CHECK (("status" = 'posted') = ("postedOn" IS NOT NULL));
ALTER TABLE "plan" ADD CONSTRAINT "plan_parts" CHECK (cardinality("themes") = 3 AND cardinality("objectives") = 13);

GRANT SELECT, INSERT, UPDATE ON "campaign", "post", "plan" TO ai4smes_app;

DO $$
DECLARE
  name text;
  rule text;
BEGIN
  FOREACH name IN ARRAY ARRAY['campaign', 'post', 'plan'] LOOP
    rule := CASE WHEN name = 'plan' THEN 'may_manage_content()' ELSE 'may_write()' END;
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('CREATE POLICY "own business" ON %I TO ai4smes_app
      USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id())', name);
    EXECUTE format('CREATE POLICY "adding needs a role" ON %I AS RESTRICTIVE FOR INSERT TO ai4smes_app WITH CHECK ((SELECT %s))', name, rule);
    EXECUTE format('CREATE POLICY "changing needs a role" ON %I AS RESTRICTIVE FOR UPDATE TO ai4smes_app USING (true) WITH CHECK ((SELECT %s))', name, rule);
  END LOOP;
END $$;

-- An approval belongs to what was read. Only an approved post can be written down as posted, and then it stays as it was.
CREATE FUNCTION protect_post() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."status" := 'draft';
  ELSIF (NEW."channel", NEW."format", NEW."text", NEW."callToAction", NEW."hashtags") IS DISTINCT FROM (OLD."channel", OLD."format", OLD."text", OLD."callToAction", OLD."hashtags") THEN
    IF OLD."status" = 'posted' THEN
      RAISE EXCEPTION 'a posted text cannot change' USING ERRCODE = 'check_violation', CONSTRAINT = 'post_is_final';
    END IF;
    NEW."status" := 'draft';
  ELSIF NEW."status" <> OLD."status" THEN
    IF 'posted' IN (NEW."status", OLD."status") THEN
      IF 'approved' NOT IN (NEW."status", OLD."status") THEN
        RAISE EXCEPTION 'only an approved post can be posted' USING ERRCODE = 'check_violation', CONSTRAINT = 'post_needs_approval';
      END IF;
    ELSIF 'approved' IN (NEW."status", OLD."status") AND NOT may_manage_content() THEN
      RAISE EXCEPTION 'this role cannot decide about posts' USING ERRCODE = 'check_violation', CONSTRAINT = 'post_decision_needs_a_role';
    END IF;
  END IF;
  IF NEW."status" <> 'posted' THEN
    NEW."postedOn" := NULL;
    NEW."postedLink" := NULL;
    NEW."postedById" := NULL;
  ELSIF OLD."status" <> 'posted' THEN
    NEW."postedById" := NULLIF(current_setting('app.actor_id', true), '');
  ELSE
    NEW."postedById" := OLD."postedById";
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "protect_post" BEFORE INSERT OR UPDATE ON "post" FOR EACH ROW EXECUTE FUNCTION protect_post();

-- The activity log also covers marketing.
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
  -- A plan is one entry, not one for each of the posts it suggests or takes away again.
  IF TG_TABLE_NAME = 'post' AND item->>'planId' IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN RETURN NULL; END IF;
    IF changed = ARRAY['archivedAt'] AND item->>'archivedAt' IS NOT NULL THEN
      IF EXISTS (SELECT FROM "plan" p WHERE p."id" = (item->>'planId')::uuid AND p."archivedAt" = (item->>'archivedAt')::timestamptz) THEN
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
    WHEN TG_TABLE_NAME = 'post' AND 'status' = ANY (changed) AND NOT changed && ARRAY['channel', 'format', 'text', 'callToAction', 'hashtags']
      THEN CASE WHEN to_jsonb(OLD)->>'status' = 'posted' THEN 'unposted' ELSE CASE item->>'status' WHEN 'review' THEN 'submitted' WHEN 'approved' THEN 'approved' WHEN 'posted' THEN 'posted' ELSE 'returned' END END
    ELSE 'updated'
  END;

  INSERT INTO "audit_event" ("organizationId", "actorType", "actorId", "action", "entityType", "entityId", "changedFields")
  VALUES (business, CASE WHEN actor IS NULL THEN 'system' ELSE 'user' END::"actorType", actor, TG_TABLE_NAME || '.' || what, TG_TABLE_NAME, subject, changed);
  RETURN NULL;
END
$$;

CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "campaign" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "post" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "plan" FOR EACH ROW EXECUTE FUNCTION log_change();
