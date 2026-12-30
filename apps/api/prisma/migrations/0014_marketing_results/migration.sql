-- AlterTable
ALTER TABLE "deal" ADD COLUMN     "campaignId" UUID;

-- AlterTable
ALTER TABLE "expense" ADD COLUMN     "campaignId" UUID;

-- AlterTable
ALTER TABLE "campaign" ADD COLUMN     "budgetMinor" BIGINT,
ADD COLUMN     "currency" CHAR(3);

-- AlterTable
ALTER TABLE "post" ADD COLUMN     "clicks" INTEGER,
ADD COLUMN     "enquiries" INTEGER,
ADD COLUMN     "measuredById" TEXT,
ADD COLUMN     "measuredOn" DATE,
ADD COLUMN     "reach" INTEGER,
ADD COLUMN     "reactions" INTEGER;

-- CreateIndex
CREATE INDEX "deal_organizationId_campaignId_idx" ON "deal"("organizationId", "campaignId");

-- CreateIndex
CREATE INDEX "expense_organizationId_campaignId_idx" ON "expense"("organizationId", "campaignId");

-- AddForeignKey
ALTER TABLE "deal" ADD CONSTRAINT "deal_organizationId_campaignId_fkey" FOREIGN KEY ("organizationId", "campaignId") REFERENCES "campaign"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_organizationId_campaignId_fkey" FOREIGN KEY ("organizationId", "campaignId") REFERENCES "campaign"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot describe.
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_budget" CHECK (num_nonnulls("budgetMinor", "currency") <> 1 AND coalesce("budgetMinor" > 0 AND "currency" ~ '^[A-Z]{3}$', true));
ALTER TABLE "post" ADD CONSTRAINT "post_results_in_range" CHECK ("reach" >= 0 AND "reactions" >= 0 AND "clicks" >= 0 AND "enquiries" >= 0);
-- Results belong to something that was posted, and say from which day they are.
ALTER TABLE "post" ADD CONSTRAINT "post_results" CHECK (CASE
  WHEN num_nonnulls("reach", "reactions", "clicks", "enquiries") = 0 THEN "measuredOn" IS NULL
  ELSE "status" = 'posted' AND "measuredOn" IS NOT NULL AND "measuredOn" >= "postedOn" END);

-- A budget is decided by the same people who decide about posts.
CREATE FUNCTION protect_budget() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF NOT may_manage_content() THEN
    RAISE EXCEPTION 'this role cannot decide about budgets' USING ERRCODE = 'check_violation', CONSTRAINT = 'budget_needs_a_role';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "protect_new_budget" BEFORE INSERT ON "campaign" FOR EACH ROW WHEN (NEW."budgetMinor" IS NOT NULL) EXECUTE FUNCTION protect_budget();
CREATE TRIGGER "protect_budget" BEFORE UPDATE ON "campaign" FOR EACH ROW
  WHEN ((NEW."budgetMinor", NEW."currency") IS DISTINCT FROM (OLD."budgetMinor", OLD."currency")) EXECUTE FUNCTION protect_budget();

-- As before, and the database notes who typed in the results.
CREATE OR REPLACE FUNCTION protect_post() RETURNS trigger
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
  IF NEW."measuredOn" IS NULL THEN
    NEW."measuredById" := NULL;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW."measuredById" := CASE
      WHEN (NEW."reach", NEW."reactions", NEW."clicks", NEW."enquiries", NEW."measuredOn") IS DISTINCT FROM (OLD."reach", OLD."reactions", OLD."clicks", OLD."enquiries", OLD."measuredOn") THEN NULLIF(current_setting('app.actor_id', true), '')
      ELSE OLD."measuredById" END;
  END IF;
  RETURN NEW;
END
$$;

-- The activity log also covers results.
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
    WHEN TG_TABLE_NAME = 'post' AND changed && ARRAY['reach', 'reactions', 'clicks', 'enquiries', 'measuredOn'] THEN 'measured'
    ELSE 'updated'
  END;

  INSERT INTO "audit_event" ("organizationId", "actorType", "actorId", "action", "entityType", "entityId", "changedFields")
  VALUES (business, CASE WHEN actor IS NULL THEN 'system' ELSE 'user' END::"actorType", actor, TG_TABLE_NAME || '.' || what, TG_TABLE_NAME, subject, changed);
  RETURN NULL;
END
$$;
