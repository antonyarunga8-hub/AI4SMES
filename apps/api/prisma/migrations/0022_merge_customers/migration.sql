-- AlterTable
ALTER TABLE "company" ADD COLUMN     "mergedIntoId" UUID;

-- AlterTable
ALTER TABLE "contact" ADD COLUMN     "mergedIntoId" UUID;

-- CreateIndex
CREATE INDEX "company_organizationId_mergedIntoId_idx" ON "company"("organizationId", "mergedIntoId");

-- CreateIndex
CREATE INDEX "contact_organizationId_mergedIntoId_idx" ON "contact"("organizationId", "mergedIntoId");

-- AddForeignKey
ALTER TABLE "company" ADD CONSTRAINT "company_organizationId_mergedIntoId_fkey" FOREIGN KEY ("organizationId", "mergedIntoId") REFERENCES "company"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact" ADD CONSTRAINT "contact_organizationId_mergedIntoId_fkey" FOREIGN KEY ("organizationId", "mergedIntoId") REFERENCES "contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Only an archived record can have been merged, and never into itself.
ALTER TABLE "company" ADD CONSTRAINT "company_merged" CHECK ("mergedIntoId" IS NULL OR ("archivedAt" IS NOT NULL AND "mergedIntoId" <> "id"));
ALTER TABLE "contact" ADD CONSTRAINT "contact_merged" CHECK ("mergedIntoId" IS NULL OR ("archivedAt" IS NOT NULL AND "mergedIntoId" <> "id"));

-- The activity log records a merge once, not for each deal, task or note that moves with it.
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
    IF changed <@ ARRAY['paidMinor', 'creditedMinor', 'balanceMinor', 'nextNumber', 'nextCredit', 'nextOn', 'lastOn'] THEN RETURN NULL; END IF;
    -- What moves because its company or contact was merged. Nested, because the login account also writes to this log.
    IF TG_TABLE_NAME IN ('contact', 'deal', 'task', 'note') THEN
      IF changed = ARRAY['companyId'] THEN
        IF EXISTS (SELECT FROM "company" c WHERE c."id" = (to_jsonb(OLD)->>'companyId')::uuid AND c."mergedIntoId" = (item->>'companyId')::uuid) THEN RETURN NULL; END IF;
      ELSIF changed = ARRAY['contactId'] THEN
        IF EXISTS (SELECT FROM "contact" c WHERE c."id" = (to_jsonb(OLD)->>'contactId')::uuid AND c."mergedIntoId" = (item->>'contactId')::uuid) THEN RETURN NULL; END IF;
      END IF;
    END IF;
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
    WHEN TG_TABLE_NAME IN ('task', 'invoice') AND TG_OP = 'INSERT' AND current_setting('app.automation', true) = 'on' THEN 'automated'
    WHEN TG_TABLE_NAME = 'payment' AND TG_OP = 'INSERT' AND (item->>'refund')::boolean THEN 'refunded'
    WHEN TG_OP = 'INSERT' THEN 'created'
    WHEN TG_OP = 'DELETE' THEN 'deleted'
    WHEN 'mergedIntoId' = ANY (changed) AND item->>'mergedIntoId' IS NOT NULL THEN 'merged'
    WHEN 'archivedAt' = ANY (changed) THEN CASE WHEN item->>'archivedAt' IS NULL THEN 'restored' ELSE 'archived' END
    WHEN TG_TABLE_NAME IN ('automation', 'recurring_invoice') AND 'enabled' = ANY (changed) THEN CASE WHEN (item->>'enabled')::boolean THEN 'started' ELSE 'paused' END
    WHEN TG_TABLE_NAME = 'deal' AND 'stage' = ANY (changed) THEN 'moved'
    WHEN TG_TABLE_NAME = 'task' AND 'doneAt' = ANY (changed) THEN CASE WHEN item->>'doneAt' IS NULL THEN 'reopened' ELSE 'completed' END
    WHEN TG_TABLE_NAME = 'offer' AND 'status' = ANY (changed) THEN CASE item->>'status' WHEN 'open' THEN CASE WHEN 'number' = ANY (changed) THEN 'issued' ELSE 'reopened' END ELSE item->>'status' END
    WHEN TG_TABLE_NAME = 'offer' AND 'invoiceId' = ANY (changed) THEN 'invoiced'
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
