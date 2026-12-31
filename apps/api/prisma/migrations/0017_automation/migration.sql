-- CreateTable
CREATE TABLE "automation" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "days" INTEGER NOT NULL,
    "older" BOOLEAN NOT NULL DEFAULT false,
    "taskName" TEXT NOT NULL,
    "dueInDays" INTEGER,
    "assigneeId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMPTZ,
    "enabledById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "automation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automated_task" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "automationId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "taskId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automated_task_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "automation_organizationId_id_key" ON "automation"("organizationId", "id");

-- CreateIndex
CREATE INDEX "automated_task_organizationId_automationId_createdAt_idx" ON "automated_task"("organizationId", "automationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "automated_task_automationId_key_key" ON "automated_task"("automationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "automated_task_organizationId_taskId_key" ON "automated_task"("organizationId", "taskId");

-- CreateIndex
CREATE UNIQUE INDEX "task_organizationId_id_key" ON "task"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "automation" ADD CONSTRAINT "automation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automated_task" ADD CONSTRAINT "automated_task_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automated_task" ADD CONSTRAINT "automated_task_organizationId_automationId_fkey" FOREIGN KEY ("organizationId", "automationId") REFERENCES "automation"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automated_task" ADD CONSTRAINT "automated_task_organizationId_taskId_fkey" FOREIGN KEY ("organizationId", "taskId") REFERENCES "task"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot describe.
ALTER TABLE "automation" ADD CONSTRAINT "automation_task_name_length" CHECK (length("taskName") BETWEEN 1 AND 120),
  ADD CONSTRAINT "automation_due" CHECK ("dueInDays" BETWEEN 0 AND 365),
  ADD CONSTRAINT "automation_days" CHECK (CASE "trigger"
    WHEN 'invoice_late' THEN "days" BETWEEN 1 AND 365
    WHEN 'order_late' THEN "days" BETWEEN 1 AND 365
    WHEN 'deal_quiet' THEN "days" BETWEEN 1 AND 365
    WHEN 'deal_won' THEN "days" BETWEEN 0 AND 365
    WHEN 'weekly' THEN "days" BETWEEN 0 AND 6
    WHEN 'monthly' THEN "days" BETWEEN 1 AND 28
    ELSE false END);

CREATE FUNCTION may_manage_business() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT EXISTS (
      SELECT FROM "member"
      WHERE "organizationId" = current_organization_id() AND "userId" = current_setting('app.actor_id', true) AND "role" IN ('owner', 'admin')
    )
  $$;

GRANT SELECT, INSERT, UPDATE ON "automation" TO ai4smes_app;
GRANT SELECT, INSERT ON "automated_task" TO ai4smes_app;

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['automation', 'automated_task'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('CREATE POLICY "own business" ON %I TO ai4smes_app
      USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id())', name);
    EXECUTE format('CREATE POLICY "adding needs a role" ON %I AS RESTRICTIVE FOR INSERT TO ai4smes_app WITH CHECK ((SELECT may_manage_business()))', name);
    EXECUTE format('CREATE POLICY "changing needs a role" ON %I AS RESTRICTIVE FOR UPDATE TO ai4smes_app USING (true) WITH CHECK ((SELECT may_manage_business()))', name);
  END LOOP;
END $$;

-- The clock belongs to no business. It sees only which rules are switched on.
CREATE POLICY "switched on" ON "automation" FOR SELECT TO ai4smes_app
  USING (current_organization_id() IS NULL AND "enabled");

-- A rule begins switched off, and works with the rights of the person who switched it on or last changed it.
CREATE FUNCTION protect_automation() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."archivedAt" IS NOT NULL THEN
    NEW."enabled" := false;
  END IF;
  IF NOT NEW."enabled" THEN
    NEW."enabledAt" := NULL;
    NEW."enabledById" := NULL;
    RETURN NEW;
  END IF;
  -- Another condition counts from now on.
  IF NOT OLD."enabled" OR (NEW."trigger", NEW."days", NEW."older") IS DISTINCT FROM (OLD."trigger", OLD."days", OLD."older") THEN
    NEW."enabledAt" := now();
  ELSE
    NEW."enabledAt" := OLD."enabledAt";
  END IF;
  NEW."enabledById" := NULLIF(current_setting('app.actor_id', true), '');
  RETURN NEW;
END
$$;

CREATE TRIGGER "protect_automation" BEFORE INSERT OR UPDATE ON "automation" FOR EACH ROW EXECUTE FUNCTION protect_automation();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "automation" FOR EACH ROW EXECUTE FUNCTION log_change();

-- The activity log also covers rules, and says which tasks they added.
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
    WHEN TG_TABLE_NAME = 'task' AND TG_OP = 'INSERT' AND current_setting('app.automation', true) = 'on' THEN 'automated'
    WHEN TG_OP = 'INSERT' THEN 'created'
    WHEN TG_OP = 'DELETE' THEN 'deleted'
    WHEN 'archivedAt' = ANY (changed) THEN CASE WHEN item->>'archivedAt' IS NULL THEN 'restored' ELSE 'archived' END
    WHEN TG_TABLE_NAME = 'automation' AND 'enabled' = ANY (changed) THEN CASE WHEN (item->>'enabled')::boolean THEN 'started' ELSE 'paused' END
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
    WHEN TG_TABLE_NAME = 'post' AND 'status' = ANY (changed) AND NOT changed && ARRAY['channel', 'format', 'text', 'callToAction', 'hashtags', 'images']
      THEN CASE WHEN to_jsonb(OLD)->>'status' = 'posted' THEN 'unposted' ELSE CASE item->>'status' WHEN 'review' THEN 'submitted' WHEN 'approved' THEN 'approved' WHEN 'posted' THEN 'posted' ELSE 'returned' END END
    WHEN TG_TABLE_NAME = 'purchase' AND 'status' = ANY (changed) AND NOT changed && ARRAY['name', 'reason', 'neededOn', 'deliverTo', 'items', 'quoteId', 'choiceReason']
      THEN CASE item->>'status' WHEN 'review' THEN 'submitted' WHEN 'draft' THEN 'returned' ELSE item->>'status' END
    WHEN TG_TABLE_NAME = 'purchase' AND 'quoteId' = ANY (changed) THEN 'chosen'
    WHEN TG_TABLE_NAME = 'quote' AND 'answeredOn' = ANY (changed) THEN CASE WHEN item->>'amountMinor' IS NULL THEN 'declined' ELSE 'answered' END
    WHEN TG_TABLE_NAME = 'post' AND changed && ARRAY['reach', 'reactions', 'clicks', 'enquiries', 'measuredOn'] THEN 'measured'
    ELSE 'updated'
  END;

  INSERT INTO "audit_event" ("organizationId", "actorType", "actorId", "action", "entityType", "entityId", "changedFields")
  VALUES (business, CASE WHEN actor IS NULL THEN 'system' ELSE 'user' END::"actorType", actor, TG_TABLE_NAME || '.' || what, TG_TABLE_NAME, subject, changed);
  RETURN NULL;
END
$$;
