-- AlterTable
ALTER TABLE "invoice" ADD COLUMN     "balanceMinor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "creditedMinor" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "payment" ADD COLUMN     "refund" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "finance_settings" ADD COLUMN     "nextCredit" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "offer" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "number" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "currency" CHAR(3) NOT NULL,
    "issuedOn" DATE NOT NULL,
    "validUntil" DATE NOT NULL,
    "lines" JSONB NOT NULL,
    "taxes" JSONB NOT NULL,
    "netMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "companyId" UUID,
    "contactId" UUID,
    "dealId" UUID,
    "customerName" TEXT NOT NULL,
    "customerAddress" TEXT,
    "customerTaxNumber" TEXT,
    "message" TEXT,
    "sellerName" TEXT,
    "sellerAddress" TEXT,
    "sellerTaxNumber" TEXT,
    "taxName" TEXT,
    "issuedAt" TIMESTAMPTZ,
    "decidedOn" DATE,
    "decisionNote" TEXT,
    "invoiceId" UUID,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "letterhead" (
    "organizationId" TEXT NOT NULL,
    "sellerName" TEXT,
    "sellerAddress" TEXT,
    "taxNumber" TEXT,
    "taxName" TEXT NOT NULL DEFAULT 'Tax',
    "nextOffer" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "letterhead_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "credit_note" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "invoiceId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "issuedOn" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "lines" JSONB NOT NULL,
    "taxes" JSONB NOT NULL,
    "netMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_note_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "offer_organizationId_status_idx" ON "offer"("organizationId", "status");

-- CreateIndex
CREATE INDEX "offer_organizationId_companyId_idx" ON "offer"("organizationId", "companyId");

-- CreateIndex
CREATE INDEX "offer_organizationId_contactId_idx" ON "offer"("organizationId", "contactId");

-- CreateIndex
CREATE INDEX "offer_organizationId_dealId_idx" ON "offer"("organizationId", "dealId");

-- CreateIndex
CREATE INDEX "offer_organizationId_invoiceId_idx" ON "offer"("organizationId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "offer_organizationId_number_key" ON "offer"("organizationId", "number");

-- CreateIndex
CREATE INDEX "credit_note_organizationId_invoiceId_idx" ON "credit_note"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "credit_note_organizationId_issuedOn_idx" ON "credit_note"("organizationId", "issuedOn");

-- CreateIndex
CREATE UNIQUE INDEX "credit_note_organizationId_number_key" ON "credit_note"("organizationId", "number");

-- AddForeignKey
ALTER TABLE "offer" ADD CONSTRAINT "offer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer" ADD CONSTRAINT "offer_organizationId_companyId_fkey" FOREIGN KEY ("organizationId", "companyId") REFERENCES "company"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer" ADD CONSTRAINT "offer_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer" ADD CONSTRAINT "offer_organizationId_dealId_fkey" FOREIGN KEY ("organizationId", "dealId") REFERENCES "deal"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer" ADD CONSTRAINT "offer_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "invoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "letterhead" ADD CONSTRAINT "letterhead_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_note" ADD CONSTRAINT "credit_note_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_note" ADD CONSTRAINT "credit_note_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "invoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot describe.
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_credited_in_range" CHECK ("creditedMinor" >= 0 AND "creditedMinor" <= greatest("totalMinor", 0)),
  ADD CONSTRAINT "invoice_void_is_uncredited" CHECK ("voidedAt" IS NULL OR "creditedMinor" = 0),
  ADD CONSTRAINT "invoice_unissued_is_uncredited" CHECK ("issuedAt" IS NOT NULL OR "creditedMinor" = 0);
ALTER TABLE "finance_settings" ADD CONSTRAINT "finance_settings_next_credit" CHECK ("nextCredit" >= 1);
ALTER TABLE "letterhead" ADD CONSTRAINT "letterhead_next_offer" CHECK ("nextOffer" >= 1);
ALTER TABLE "credit_note" ADD CONSTRAINT "credit_note_adds_up" CHECK ("totalMinor" = "netMinor" + "taxMinor" AND "totalMinor" > 0),
  ADD CONSTRAINT "credit_note_reason_length" CHECK (length("reason") BETWEEN 1 AND 300);
ALTER TABLE "offer" ADD CONSTRAINT "offer_status_known" CHECK ("status" IN ('draft', 'open', 'accepted', 'declined', 'withdrawn', 'discarded')),
  ADD CONSTRAINT "offer_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "offer_valid_after_issue" CHECK ("validUntil" >= "issuedOn"),
  ADD CONSTRAINT "offer_adds_up" CHECK ("totalMinor" = "netMinor" + "taxMinor"),
  ADD CONSTRAINT "offer_number_when_issued" CHECK (("status" IN ('draft', 'discarded')) = ("number" IS NULL) AND ("number" IS NULL) = ("issuedAt" IS NULL)),
  ADD CONSTRAINT "offer_issued_is_complete" CHECK ("number" IS NULL OR ("totalMinor" > 0 AND "sellerName" IS NOT NULL AND "taxName" IS NOT NULL)),
  ADD CONSTRAINT "offer_decided" CHECK (("status" IN ('accepted', 'declined')) = ("decidedOn" IS NOT NULL)),
  ADD CONSTRAINT "offer_invoice_after_yes" CHECK ("invoiceId" IS NULL OR "status" = 'accepted');

-- What was there before gets its balance, and quotes get the details of the business.
-- The owner of a protected table sees no rows either, so the protection rests for a moment. Everything here happens at once or not at all.
ALTER TABLE "invoice" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "invoice" DISABLE TRIGGER USER;
UPDATE "invoice" SET "balanceMinor" = "totalMinor" - "paidMinor";
ALTER TABLE "invoice" ENABLE TRIGGER USER;
ALTER TABLE "invoice" FORCE ROW LEVEL SECURITY;
ALTER TABLE "finance_settings" NO FORCE ROW LEVEL SECURITY;
INSERT INTO "letterhead" ("organizationId", "sellerName", "sellerAddress", "taxNumber", "taxName")
  SELECT "organizationId", "sellerName", "sellerAddress", "taxNumber", "taxName" FROM "finance_settings";
ALTER TABLE "finance_settings" FORCE ROW LEVEL SECURITY;

CREATE FUNCTION may_manage_quotes() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT EXISTS (
      SELECT FROM "member"
      WHERE "organizationId" = current_organization_id() AND "userId" = current_setting('app.actor_id', true) AND "role" IN ('owner', 'admin', 'sales_manager', 'finance_manager')
    )
  $$;

GRANT SELECT, INSERT, UPDATE ON "offer", "letterhead" TO ai4smes_app;
GRANT SELECT, INSERT ON "credit_note" TO ai4smes_app;

DO $$
DECLARE
  name text;
  rule text;
BEGIN
  FOR name, rule IN VALUES ('offer', 'may_write()'), ('letterhead', 'may_manage_quotes()') LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('CREATE POLICY "own business" ON %I TO ai4smes_app
      USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id())', name);
    EXECUTE format('CREATE POLICY "adding needs a role" ON %I AS RESTRICTIVE FOR INSERT TO ai4smes_app WITH CHECK ((SELECT %s))', name, rule);
    EXECUTE format('CREATE POLICY "changing needs a role" ON %I AS RESTRICTIVE FOR UPDATE TO ai4smes_app USING (true) WITH CHECK ((SELECT %s))', name, rule);
  END LOOP;
END $$;
ALTER TABLE "credit_note" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "credit_note" FORCE ROW LEVEL SECURITY;
CREATE POLICY "own business" ON "credit_note" TO ai4smes_app
  USING ("organizationId" = current_organization_id() AND (SELECT may_use_finance()))
  WITH CHECK ("organizationId" = current_organization_id() AND (SELECT may_use_finance()));

-- Quotes carry the same details as invoices.
CREATE FUNCTION copy_letterhead() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  INSERT INTO "letterhead" ("organizationId", "sellerName", "sellerAddress", "taxNumber", "taxName")
    VALUES (NEW."organizationId", NEW."sellerName", NEW."sellerAddress", NEW."taxNumber", NEW."taxName")
    ON CONFLICT ("organizationId") DO UPDATE SET "sellerName" = EXCLUDED."sellerName", "sellerAddress" = EXCLUDED."sellerAddress", "taxNumber" = EXCLUDED."taxNumber", "taxName" = EXCLUDED."taxName";
  RETURN NULL;
END
$$;

CREATE TRIGGER "copy_letterhead" AFTER INSERT OR UPDATE OF "sellerName", "sellerAddress", "taxNumber", "taxName" ON "finance_settings"
  FOR EACH ROW EXECUTE FUNCTION copy_letterhead();

-- An issued quote stays as it was sent. Only the answer to it can be written down.
CREATE FUNCTION protect_offer() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  may_change text[] := ARRAY['status', 'decidedOn', 'decisionNote', 'invoiceId', 'updatedAt'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."status" := 'draft';
    NEW."invoiceId" := NULL;
    RETURN NEW;
  END IF;
  IF OLD."status" IN ('withdrawn', 'discarded') THEN
    RAISE EXCEPTION 'this quote has ended' USING ERRCODE = 'check_violation', CONSTRAINT = 'offer_has_ended';
  END IF;
  IF OLD."number" IS NOT NULL AND to_jsonb(NEW) - may_change IS DISTINCT FROM to_jsonb(OLD) - may_change THEN
    RAISE EXCEPTION 'an issued quote cannot be changed' USING ERRCODE = 'check_violation', CONSTRAINT = 'offer_issued_is_final';
  END IF;
  IF NEW."invoiceId" IS DISTINCT FROM OLD."invoiceId" AND (NEW."invoiceId" IS NULL OR NOT may_use_finance()) THEN
    RAISE EXCEPTION 'this role cannot make an invoice' USING ERRCODE = 'check_violation', CONSTRAINT = 'offer_invoice_needs_a_role';
  END IF;
  IF NEW."status" <> OLD."status" THEN
    IF (OLD."status", NEW."status") NOT IN (('draft', 'open'), ('draft', 'discarded'), ('open', 'accepted'), ('open', 'declined'), ('open', 'withdrawn'), ('accepted', 'open'), ('declined', 'open')) THEN
      RAISE EXCEPTION 'a quote cannot go this way' USING ERRCODE = 'check_violation', CONSTRAINT = 'offer_step';
    END IF;
    IF 'withdrawn' = NEW."status" OR OLD."status" = 'draft' AND NEW."status" = 'open' THEN
      IF NOT may_manage_quotes() THEN
        RAISE EXCEPTION 'this role cannot decide about quotes' USING ERRCODE = 'check_violation', CONSTRAINT = 'offer_decision_needs_a_role';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "protect_offer" BEFORE INSERT OR UPDATE ON "offer" FOR EACH ROW EXECUTE FUNCTION protect_offer();
CREATE TRIGGER "lock_money" AFTER INSERT ON "offer" FOR EACH ROW EXECUTE FUNCTION lock_money();

CREATE FUNCTION keep_offer_numbers_rising() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF NEW."nextOffer" < OLD."nextOffer" THEN
    RAISE EXCEPTION 'the next number cannot go down' USING ERRCODE = 'check_violation', CONSTRAINT = 'letterhead_numbers_rise';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "keep_offer_numbers_rising" BEFORE UPDATE OF "nextOffer" ON "letterhead"
  FOR EACH ROW EXECUTE FUNCTION keep_offer_numbers_rising();

CREATE OR REPLACE FUNCTION keep_numbers_rising() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF NEW."nextNumber" < OLD."nextNumber" OR NEW."nextCredit" < OLD."nextCredit" THEN
    RAISE EXCEPTION 'the next number cannot go down' USING ERRCODE = 'check_violation', CONSTRAINT = 'finance_settings_numbers_rise';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER "keep_numbers_rising" ON "finance_settings";
CREATE TRIGGER "keep_numbers_rising" BEFORE UPDATE OF "nextNumber", "nextCredit" ON "finance_settings"
  FOR EACH ROW EXECUTE FUNCTION keep_numbers_rising();

-- Payments, refunds and credit notes decide what is owed. Nobody sets it.
CREATE OR REPLACE FUNCTION protect_invoice() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  may_change text[] := ARRAY['paidMinor', 'creditedMinor', 'balanceMinor', 'voidedAt', 'voidReason', 'importKey', 'updatedAt'];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."voidedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'a void invoice cannot be changed' USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_void_is_final';
    END IF;
    IF OLD."issuedAt" IS NOT NULL AND to_jsonb(NEW) - may_change IS DISTINCT FROM to_jsonb(OLD) - may_change THEN
      RAISE EXCEPTION 'an issued invoice cannot be changed' USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_issued_is_final';
    END IF;
    IF NEW."paidMinor" <> OLD."paidMinor" AND NEW."paidMinor" <> (
      SELECT coalesce(sum(CASE WHEN "refund" THEN -"amountMinor" ELSE "amountMinor" END), 0) FROM "payment" WHERE "organizationId" = NEW."organizationId" AND "invoiceId" = NEW."id" AND "cancelledAt" IS NULL
    ) THEN
      RAISE EXCEPTION 'the paid amount is the sum of the payments' USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_paid_is_sum';
    END IF;
    IF NEW."creditedMinor" <> OLD."creditedMinor" AND NEW."creditedMinor" <> (
      SELECT coalesce(sum("totalMinor"), 0) FROM "credit_note" WHERE "organizationId" = NEW."organizationId" AND "invoiceId" = NEW."id"
    ) THEN
      RAISE EXCEPTION 'the credited amount is the sum of the credit notes' USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_credited_is_sum';
    END IF;
  ELSE
    NEW."paidMinor" := 0;
    NEW."creditedMinor" := 0;
  END IF;
  NEW."balanceMinor" := NEW."totalMinor" - NEW."paidMinor" - NEW."creditedMinor";
  RETURN NEW;
END
$$;
DROP TRIGGER "protect_invoice" ON "invoice";
CREATE TRIGGER "protect_invoice" BEFORE INSERT OR UPDATE ON "invoice" FOR EACH ROW EXECUTE FUNCTION protect_invoice();

CREATE OR REPLACE FUNCTION add_up_payments() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  bill record;
BEGIN
  SELECT * INTO bill FROM "invoice" WHERE "organizationId" = NEW."organizationId" AND "id" = NEW."invoiceId" FOR UPDATE;
  IF TG_OP = 'INSERT' AND NEW."refund" AND NEW."amountMinor" > -bill."balanceMinor" THEN
    RAISE EXCEPTION 'this is more than the customer gets back' USING ERRCODE = 'check_violation', CONSTRAINT = 'payment_refund_in_range';
  END IF;
  IF TG_OP = 'INSERT' AND NOT NEW."refund" AND NEW."amountMinor" > bill."balanceMinor" THEN
    RAISE EXCEPTION 'this is more than is still owed' USING ERRCODE = 'check_violation', CONSTRAINT = 'payment_in_range';
  END IF;
  UPDATE "invoice" SET "paidMinor" = (
    SELECT coalesce(sum(CASE WHEN "refund" THEN -"amountMinor" ELSE "amountMinor" END), 0) FROM "payment" WHERE "organizationId" = NEW."organizationId" AND "invoiceId" = NEW."invoiceId" AND "cancelledAt" IS NULL
  ) WHERE "organizationId" = NEW."organizationId" AND "id" = NEW."invoiceId";
  RETURN NULL;
END
$$;

CREATE FUNCTION add_up_credit_notes() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  bill record;
BEGIN
  SELECT * INTO bill FROM "invoice" WHERE "organizationId" = NEW."organizationId" AND "id" = NEW."invoiceId" FOR UPDATE;
  IF bill."issuedAt" IS NULL OR bill."voidedAt" IS NOT NULL OR bill."currency" <> NEW."currency" THEN
    RAISE EXCEPTION 'only an issued invoice can be credited, in its own currency' USING ERRCODE = 'check_violation', CONSTRAINT = 'credit_note_needs_invoice';
  END IF;
  UPDATE "invoice" SET "creditedMinor" = (
    SELECT sum("totalMinor") FROM "credit_note" WHERE "organizationId" = NEW."organizationId" AND "invoiceId" = NEW."invoiceId"
  ) WHERE "organizationId" = NEW."organizationId" AND "id" = NEW."invoiceId";
  RETURN NULL;
END
$$;

CREATE TRIGGER "add_up_credit_notes" AFTER INSERT ON "credit_note" FOR EACH ROW EXECUTE FUNCTION add_up_credit_notes();
CREATE TRIGGER "log_change" AFTER INSERT ON "credit_note" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "offer" FOR EACH ROW EXECUTE FUNCTION log_change();

-- The activity log also covers quotes and credit notes.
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
    IF changed <@ ARRAY['paidMinor', 'creditedMinor', 'balanceMinor', 'nextNumber', 'nextCredit'] THEN RETURN NULL; END IF;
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
    WHEN TG_TABLE_NAME = 'payment' AND TG_OP = 'INSERT' AND (item->>'refund')::boolean THEN 'refunded'
    WHEN TG_OP = 'INSERT' THEN 'created'
    WHEN TG_OP = 'DELETE' THEN 'deleted'
    WHEN 'archivedAt' = ANY (changed) THEN CASE WHEN item->>'archivedAt' IS NULL THEN 'restored' ELSE 'archived' END
    WHEN TG_TABLE_NAME = 'automation' AND 'enabled' = ANY (changed) THEN CASE WHEN (item->>'enabled')::boolean THEN 'started' ELSE 'paused' END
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
