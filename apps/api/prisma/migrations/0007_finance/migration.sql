-- CreateTable
CREATE TABLE "invoice" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "number" TEXT,
    "currency" CHAR(3) NOT NULL,
    "issuedOn" DATE NOT NULL,
    "dueOn" DATE NOT NULL,
    "lines" JSONB NOT NULL,
    "taxes" JSONB NOT NULL,
    "netMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "companyId" UUID,
    "contactId" UUID,
    "customerName" TEXT NOT NULL,
    "customerAddress" TEXT,
    "customerTaxNumber" TEXT,
    "message" TEXT,
    "sellerName" TEXT,
    "sellerAddress" TEXT,
    "sellerTaxNumber" TEXT,
    "taxName" TEXT,
    "paymentDetails" TEXT,
    "issuedAt" TIMESTAMPTZ,
    "voidedAt" TIMESTAMPTZ,
    "voidReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "invoiceId" UUID NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "paidOn" DATE NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "cancelledAt" TIMESTAMPTZ,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT,
    "currency" CHAR(3) NOT NULL,
    "spentOn" DATE NOT NULL,
    "category" TEXT NOT NULL,
    "paidTo" TEXT,
    "reference" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_settings" (
    "organizationId" TEXT NOT NULL,
    "sellerName" TEXT,
    "sellerAddress" TEXT,
    "taxNumber" TEXT,
    "taxName" TEXT NOT NULL DEFAULT 'Tax',
    "paymentDetails" TEXT,
    "numberPrefix" TEXT NOT NULL DEFAULT 'INV-',
    "nextNumber" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_settings_pkey" PRIMARY KEY ("organizationId")
);

-- CreateIndex
CREATE INDEX "invoice_organizationId_issuedOn_idx" ON "invoice"("organizationId", "issuedOn");

-- CreateIndex
CREATE INDEX "invoice_organizationId_companyId_idx" ON "invoice"("organizationId", "companyId");

-- CreateIndex
CREATE INDEX "invoice_organizationId_contactId_idx" ON "invoice"("organizationId", "contactId");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_organizationId_id_key" ON "invoice"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_organizationId_number_key" ON "invoice"("organizationId", "number");

-- CreateIndex
CREATE INDEX "payment_organizationId_invoiceId_idx" ON "payment"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "payment_organizationId_paidOn_idx" ON "payment"("organizationId", "paidOn");

-- CreateIndex
CREATE INDEX "expense_organizationId_spentOn_idx" ON "expense"("organizationId", "spentOn");

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_organizationId_companyId_fkey" FOREIGN KEY ("organizationId", "companyId") REFERENCES "company"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "invoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_settings" ADD CONSTRAINT "finance_settings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- One more role, for the people who do the books.
ALTER TABLE "member" DROP CONSTRAINT "member_role_known",
  ADD CONSTRAINT "member_role_known" CHECK ("role" IN ('owner', 'admin', 'sales_manager', 'finance_manager', 'member', 'viewer'));
ALTER TABLE "invitation" DROP CONSTRAINT "invitation_role_known",
  ADD CONSTRAINT "invitation_role_known" CHECK ("role" IN ('owner', 'admin', 'sales_manager', 'finance_manager', 'member', 'viewer'));

-- Rules Prisma cannot describe.
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_due_after_issue" CHECK ("dueOn" >= "issuedOn");
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_adds_up" CHECK ("totalMinor" = "netMinor" + "taxMinor");
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_paid_in_range" CHECK ("paidMinor" >= 0 AND "paidMinor" <= greatest("totalMinor", 0));
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_number_when_issued" CHECK (("number" IS NULL) = ("issuedAt" IS NULL));
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_issued_is_complete" CHECK ("issuedAt" IS NULL OR ("totalMinor" > 0 AND "sellerName" IS NOT NULL AND "taxName" IS NOT NULL));
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_unissued_is_unpaid" CHECK ("issuedAt" IS NOT NULL OR "paidMinor" = 0);
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_void_is_unpaid" CHECK ("voidedAt" IS NULL OR "paidMinor" = 0);
ALTER TABLE "payment" ADD CONSTRAINT "payment_amount_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "payment" ADD CONSTRAINT "payment_method_known" CHECK ("method" IN ('bank_transfer', 'cash', 'card', 'mobile_money', 'cheque', 'other'));
ALTER TABLE "expense" ADD CONSTRAINT "expense_name_length" CHECK (length("name") BETWEEN 1 AND 200);
ALTER TABLE "expense" ADD CONSTRAINT "expense_amount_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "expense" ADD CONSTRAINT "expense_tax_in_range" CHECK ("taxMinor" >= 0 AND "taxMinor" < "amountMinor");
ALTER TABLE "expense" ADD CONSTRAINT "expense_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "expense" ADD CONSTRAINT "expense_category_known" CHECK ("category" IN ('goods', 'rent', 'pay', 'supplies', 'travel', 'marketing', 'software', 'utilities', 'fees', 'taxes', 'other'));
ALTER TABLE "finance_settings" ADD CONSTRAINT "finance_settings_next_number" CHECK ("nextNumber" BETWEEN 1 AND 1000000000);

-- Nobody may delete these records. Of a payment, only the cancellation can be added later.
GRANT SELECT, INSERT, UPDATE ON "invoice", "expense", "finance_settings" TO ai4smes_app;
GRANT SELECT, INSERT, UPDATE ("cancelledAt", "updatedAt") ON "payment" TO ai4smes_app;

-- The server checks the role first. The database hides finance from the others too, even if the server forgets.
CREATE FUNCTION may_use_finance() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT EXISTS (
      SELECT FROM "member"
      WHERE "organizationId" = current_organization_id() AND "userId" = current_setting('app.actor_id', true) AND "role" IN ('owner', 'admin', 'finance_manager')
    )
  $$;

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['invoice', 'payment', 'expense', 'finance_settings'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('CREATE POLICY "own business" ON %I TO ai4smes_app
      USING ("organizationId" = current_organization_id() AND (SELECT may_use_finance()))
      WITH CHECK ("organizationId" = current_organization_id() AND (SELECT may_use_finance()))', name);
  END LOOP;
END $$;

-- An issued invoice stays as it was sent.
CREATE FUNCTION protect_invoice() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  may_change text[] := ARRAY['paidMinor', 'voidedAt', 'voidReason', 'updatedAt'];
BEGIN
  IF OLD."voidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'a void invoice cannot be changed' USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_void_is_final';
  END IF;
  IF OLD."issuedAt" IS NOT NULL AND to_jsonb(NEW) - may_change IS DISTINCT FROM to_jsonb(OLD) - may_change THEN
    RAISE EXCEPTION 'an issued invoice cannot be changed' USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_issued_is_final';
  END IF;
  IF NEW."paidMinor" <> OLD."paidMinor" AND NEW."paidMinor" <> (
    SELECT coalesce(sum("amountMinor"), 0) FROM "payment" WHERE "organizationId" = NEW."organizationId" AND "invoiceId" = NEW."id" AND "cancelledAt" IS NULL
  ) THEN
    RAISE EXCEPTION 'the paid amount is the sum of the payments' USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_paid_is_sum';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "protect_invoice" BEFORE UPDATE ON "invoice"
  FOR EACH ROW EXECUTE FUNCTION protect_invoice();

-- Waiting for the invoice first makes payments entered at the same moment count one after the other.
CREATE FUNCTION add_up_payments() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  PERFORM FROM "invoice" WHERE "organizationId" = NEW."organizationId" AND "id" = NEW."invoiceId" FOR UPDATE;
  UPDATE "invoice" SET "paidMinor" = (
    SELECT coalesce(sum("amountMinor"), 0) FROM "payment" WHERE "organizationId" = NEW."organizationId" AND "invoiceId" = NEW."invoiceId" AND "cancelledAt" IS NULL
  ) WHERE "organizationId" = NEW."organizationId" AND "id" = NEW."invoiceId";
  RETURN NULL;
END
$$;

CREATE TRIGGER "add_up_payments" AFTER INSERT OR UPDATE ON "payment"
  FOR EACH ROW EXECUTE FUNCTION add_up_payments();

-- Numbers only go up, so none is given twice.
CREATE FUNCTION keep_numbers_rising() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF NEW."nextNumber" < OLD."nextNumber" THEN
    RAISE EXCEPTION 'the next number cannot go down' USING ERRCODE = 'check_violation', CONSTRAINT = 'finance_settings_numbers_rise';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "keep_numbers_rising" BEFORE UPDATE OF "nextNumber" ON "finance_settings"
  FOR EACH ROW EXECUTE FUNCTION keep_numbers_rising();

CREATE TRIGGER "lock_money" AFTER INSERT ON "invoice" FOR EACH ROW EXECUTE FUNCTION lock_money();
CREATE TRIGGER "lock_money" AFTER INSERT ON "expense" FOR EACH ROW EXECUTE FUNCTION lock_money();

-- The activity log also covers finance.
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
    ELSE 'updated'
  END;

  INSERT INTO "audit_event" ("organizationId", "actorType", "actorId", "action", "entityType", "entityId", "changedFields")
  VALUES (business, CASE WHEN actor IS NULL THEN 'system' ELSE 'user' END::"actorType", actor, TG_TABLE_NAME || '.' || what, TG_TABLE_NAME, subject, changed);
  RETURN NULL;
END
$$;

CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "invoice" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "payment" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "expense" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "finance_settings" FOR EACH ROW EXECUTE FUNCTION log_change();
