-- AlterTable
ALTER TABLE "invoice" ADD COLUMN     "recurringId" UUID,
ADD COLUMN     "recurringOn" DATE;

-- CreateTable
CREATE TABLE "recurring_invoice" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "every" INTEGER NOT NULL,
    "unit" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,
    "dueInDays" INTEGER NOT NULL,
    "nextOn" DATE,
    "lastOn" DATE,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMPTZ,
    "enabledById" TEXT,
    "currency" CHAR(3) NOT NULL,
    "lines" JSONB NOT NULL,
    "taxes" JSONB NOT NULL,
    "netMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "companyId" UUID,
    "contactId" UUID,
    "customerName" TEXT NOT NULL,
    "customerAddress" TEXT,
    "customerTaxNumber" TEXT,
    "message" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "recurring_invoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recurring_invoice_organizationId_companyId_idx" ON "recurring_invoice"("organizationId", "companyId");

-- CreateIndex
CREATE INDEX "recurring_invoice_organizationId_contactId_idx" ON "recurring_invoice"("organizationId", "contactId");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_invoice_organizationId_id_key" ON "recurring_invoice"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_organizationId_recurringId_recurringOn_key" ON "invoice"("organizationId", "recurringId", "recurringOn");

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_organizationId_recurringId_fkey" FOREIGN KEY ("organizationId", "recurringId") REFERENCES "recurring_invoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_invoice" ADD CONSTRAINT "recurring_invoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_invoice" ADD CONSTRAINT "recurring_invoice_organizationId_companyId_fkey" FOREIGN KEY ("organizationId", "companyId") REFERENCES "company"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_invoice" ADD CONSTRAINT "recurring_invoice_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot describe.
ALTER TABLE "recurring_invoice" ADD CONSTRAINT "recurring_invoice_every" CHECK ("unit" IN ('week', 'month') AND "every" BETWEEN 1 AND 52),
  ADD CONSTRAINT "recurring_invoice_due" CHECK ("dueInDays" BETWEEN 0 AND 365),
  ADD CONSTRAINT "recurring_invoice_days" CHECK ("endsOn" >= "startsOn"),
  ADD CONSTRAINT "recurring_invoice_goes_on" CHECK ("nextOn" > "lastOn" AND "nextOn" >= "startsOn" AND "nextOn" <= coalesce("endsOn", 'infinity')),
  ADD CONSTRAINT "recurring_invoice_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "recurring_invoice_adds_up" CHECK ("totalMinor" = "netMinor" + "taxMinor" AND "totalMinor" > 0);
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_recurring_has_day" CHECK (("recurringId" IS NULL) = ("recurringOn" IS NULL));

GRANT SELECT, INSERT, UPDATE ON "recurring_invoice" TO ai4smes_app;
ALTER TABLE "recurring_invoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recurring_invoice" FORCE ROW LEVEL SECURITY;
CREATE POLICY "own business" ON "recurring_invoice" TO ai4smes_app
  USING ("organizationId" = current_organization_id() AND (SELECT may_use_finance()))
  WITH CHECK ("organizationId" = current_organization_id() AND (SELECT may_use_finance()));
-- The clock belongs to no business. It sees only what is switched on.
CREATE POLICY "switched on" ON "recurring_invoice" FOR SELECT TO ai4smes_app
  USING (current_organization_id() IS NULL AND "enabled");

-- It begins switched off, works with the rights of the person who switched it on, and stays as it is while it is on.
CREATE FUNCTION protect_recurring_invoice() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  may_change text[] := ARRAY['enabled', 'enabledAt', 'enabledById', 'nextOn', 'lastOn', 'archivedAt', 'updatedAt'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."enabled" := false;
    NEW."lastOn" := NULL;
  ELSIF OLD."archivedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'this recurring invoice was removed' USING ERRCODE = 'check_violation', CONSTRAINT = 'recurring_invoice_removed';
  ELSIF OLD."enabled" AND to_jsonb(NEW) - may_change IS DISTINCT FROM to_jsonb(OLD) - may_change THEN
    RAISE EXCEPTION 'switch it off before you change it' USING ERRCODE = 'check_violation', CONSTRAINT = 'recurring_invoice_is_on';
  END IF;
  IF NEW."archivedAt" IS NOT NULL THEN
    NEW."enabled" := false;
  END IF;
  IF NOT NEW."enabled" THEN
    NEW."enabledAt" := NULL;
    NEW."enabledById" := NULL;
    NEW."nextOn" := NULL;
  ELSIF OLD."enabled" THEN
    NEW."enabledAt" := OLD."enabledAt";
    NEW."enabledById" := OLD."enabledById";
  ELSE
    NEW."enabledAt" := now();
    NEW."enabledById" := NULLIF(current_setting('app.actor_id', true), '');
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "protect_recurring_invoice" BEFORE INSERT OR UPDATE ON "recurring_invoice" FOR EACH ROW EXECUTE FUNCTION protect_recurring_invoice();
CREATE TRIGGER "lock_money" AFTER INSERT ON "recurring_invoice" FOR EACH ROW EXECUTE FUNCTION lock_money();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "recurring_invoice" FOR EACH ROW EXECUTE FUNCTION log_change();

-- The activity log also covers recurring invoices, and says which drafts they wrote.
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
