-- AlterTable
ALTER TABLE "task" ADD COLUMN     "supplierId" UUID;

-- AlterTable
ALTER TABLE "note" ADD COLUMN     "supplierId" UUID;

-- CreateTable
CREATE TABLE "supplier" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "offers" TEXT,
    "contactName" TEXT,
    "website" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "city" TEXT,
    "countryCode" CHAR(2),
    "paymentTerms" TEXT,
    "checkedOn" DATE,
    "checkNote" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "reason" TEXT,
    "neededOn" DATE,
    "deliverTo" TEXT,
    "items" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "quoteId" UUID,
    "choiceReason" TEXT,
    "statusNote" TEXT,
    "decidedById" TEXT,
    "number" INTEGER,
    "orderedAt" TIMESTAMPTZ,
    "buyerName" TEXT,
    "supplierName" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "purchaseId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "askedOn" DATE NOT NULL,
    "answeredOn" DATE,
    "amountMinor" BIGINT,
    "currency" CHAR(3),
    "deliverOn" DATE,
    "validUntil" DATE,
    "terms" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "quote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "purchaseId" UUID NOT NULL,
    "arrivedOn" DATE NOT NULL,
    "note" TEXT,
    "complete" BOOLEAN NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_organizationId_name_idx" ON "supplier"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_organizationId_id_key" ON "supplier"("organizationId", "id");

-- CreateIndex
CREATE INDEX "purchase_organizationId_status_idx" ON "purchase"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_organizationId_id_key" ON "purchase"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_organizationId_id_quoteId_key" ON "purchase"("organizationId", "id", "quoteId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_organizationId_number_key" ON "purchase"("organizationId", "number");

-- CreateIndex
CREATE INDEX "quote_organizationId_supplierId_idx" ON "quote"("organizationId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "quote_organizationId_purchaseId_id_key" ON "quote"("organizationId", "purchaseId", "id");

-- CreateIndex
CREATE INDEX "delivery_organizationId_purchaseId_idx" ON "delivery"("organizationId", "purchaseId");

-- CreateIndex
CREATE INDEX "task_organizationId_supplierId_idx" ON "task"("organizationId", "supplierId");

-- CreateIndex
CREATE INDEX "note_organizationId_supplierId_idx" ON "note"("organizationId", "supplierId");

-- AddForeignKey
ALTER TABLE "task" ADD CONSTRAINT "task_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "supplier"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "note" ADD CONSTRAINT "note_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "supplier"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_organizationId_id_quoteId_fkey" FOREIGN KEY ("organizationId", "id", "quoteId") REFERENCES "quote"("organizationId", "purchaseId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote" ADD CONSTRAINT "quote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote" ADD CONSTRAINT "quote_organizationId_purchaseId_fkey" FOREIGN KEY ("organizationId", "purchaseId") REFERENCES "purchase"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote" ADD CONSTRAINT "quote_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "supplier"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery" ADD CONSTRAINT "delivery_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery" ADD CONSTRAINT "delivery_organizationId_purchaseId_fkey" FOREIGN KEY ("organizationId", "purchaseId") REFERENCES "purchase"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One more role, for the people who buy.
ALTER TABLE "member" DROP CONSTRAINT "member_role_known",
  ADD CONSTRAINT "member_role_known" CHECK ("role" IN ('owner', 'admin', 'sales_manager', 'finance_manager', 'marketing_manager', 'purchasing_manager', 'member', 'viewer'));
ALTER TABLE "invitation" DROP CONSTRAINT "invitation_role_known",
  ADD CONSTRAINT "invitation_role_known" CHECK ("role" IN ('owner', 'admin', 'sales_manager', 'finance_manager', 'marketing_manager', 'purchasing_manager', 'member', 'viewer'));

-- Rules Prisma cannot describe.
ALTER TABLE "task" DROP CONSTRAINT "task_one_subject",
  ADD CONSTRAINT "task_one_subject" CHECK (num_nonnulls("companyId", "contactId", "dealId", "supplierId") <= 1);
ALTER TABLE "note" DROP CONSTRAINT "note_one_subject",
  ADD CONSTRAINT "note_one_subject" CHECK (num_nonnulls("companyId", "contactId", "dealId", "supplierId") = 1);
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_name_length" CHECK (length("name") BETWEEN 1 AND 200);
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_name_length" CHECK (length("name") BETWEEN 1 AND 200);
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_status" CHECK ("status" IN ('draft', 'review', 'approved', 'ordered', 'received', 'cancelled'));
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_needs_a_quote" CHECK ("status" IN ('draft', 'cancelled') OR "quoteId" IS NOT NULL);
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_order" CHECK (CASE
  WHEN "status" IN ('ordered', 'received') THEN num_nonnulls("number", "orderedAt", "buyerName", "supplierName") = 4
  WHEN "status" = 'cancelled' THEN num_nonnulls("number", "orderedAt", "buyerName", "supplierName") IN (0, 4)
  ELSE num_nonnulls("number", "orderedAt", "buyerName", "supplierName") = 0 END);
ALTER TABLE "quote" ADD CONSTRAINT "quote_amount" CHECK (num_nonnulls("amountMinor", "currency") <> 1 AND coalesce("amountMinor" > 0 AND "currency" ~ '^[A-Z]{3}$', true));
ALTER TABLE "quote" ADD CONSTRAINT "quote_answer" CHECK (CASE WHEN "answeredOn" IS NULL THEN num_nonnulls("amountMinor", "deliverOn", "validUntil", "terms") = 0 ELSE "answeredOn" >= "askedOn" END);
-- Each supplier is asked once for each purchase.
CREATE UNIQUE INDEX "quote_once" ON "quote"("organizationId", "purchaseId", "supplierId") WHERE "archivedAt" IS NULL;

GRANT SELECT, INSERT, UPDATE ON "supplier", "purchase", "quote" TO ai4smes_app;
GRANT SELECT, INSERT ON "delivery" TO ai4smes_app;

CREATE FUNCTION may_manage_purchasing() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT EXISTS (
      SELECT FROM "member"
      WHERE "organizationId" = current_organization_id() AND "userId" = current_setting('app.actor_id', true) AND "role" IN ('owner', 'admin', 'finance_manager', 'purchasing_manager')
    )
  $$;

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['supplier', 'purchase', 'quote', 'delivery'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('CREATE POLICY "own business" ON %I TO ai4smes_app
      USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id())', name);
    EXECUTE format('CREATE POLICY "adding needs a role" ON %I AS RESTRICTIVE FOR INSERT TO ai4smes_app WITH CHECK ((SELECT may_write()))', name);
    EXECUTE format('CREATE POLICY "changing needs a role" ON %I AS RESTRICTIVE FOR UPDATE TO ai4smes_app USING (true) WITH CHECK ((SELECT may_write()))', name);
  END LOOP;
END $$;

-- An approval belongs to the items and the quote that were read. An order stays as it was.
CREATE FUNCTION protect_purchase() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."status" := 'draft';
    NEW."quoteId" := NULL;
    RETURN NEW;
  END IF;
  IF OLD."status" IN ('received', 'cancelled') THEN
    RAISE EXCEPTION 'this purchase has ended' USING ERRCODE = 'check_violation', CONSTRAINT = 'purchase_is_final';
  END IF;
  IF OLD."status" = 'ordered' THEN
    IF to_jsonb(NEW) - ARRAY['status', 'statusNote', 'updatedAt'] IS DISTINCT FROM to_jsonb(OLD) - ARRAY['status', 'statusNote', 'updatedAt'] OR NEW."status" NOT IN ('ordered', 'received', 'cancelled') THEN
      RAISE EXCEPTION 'an order cannot be changed' USING ERRCODE = 'check_violation', CONSTRAINT = 'purchase_order_is_final';
    END IF;
  ELSIF (NEW."name", NEW."reason", NEW."neededOn", NEW."deliverTo", NEW."items", NEW."quoteId", NEW."choiceReason")
    IS DISTINCT FROM (OLD."name", OLD."reason", OLD."neededOn", OLD."deliverTo", OLD."items", OLD."quoteId", OLD."choiceReason") THEN
    NEW."status" := 'draft';
    RETURN NEW;
  END IF;
  IF NEW."status" <> OLD."status" THEN
    IF NEW."status" = 'ordered' AND OLD."status" <> 'approved' THEN
      RAISE EXCEPTION 'only an approved purchase can be ordered' USING ERRCODE = 'check_violation', CONSTRAINT = 'purchase_needs_approval';
    END IF;
    IF NEW."status" = 'received' AND NOT EXISTS (SELECT FROM "delivery" d WHERE d."organizationId" = NEW."organizationId" AND d."purchaseId" = NEW."id" AND d."complete") THEN
      RAISE EXCEPTION 'nobody wrote down that everything arrived' USING ERRCODE = 'check_violation', CONSTRAINT = 'purchase_needs_delivery';
    END IF;
    IF (NEW."status" IN ('approved', 'ordered') OR OLD."status" = 'approved' OR (OLD."status" = 'ordered' AND NEW."status" = 'cancelled')) AND NOT may_manage_purchasing() THEN
      RAISE EXCEPTION 'this role cannot decide about purchases' USING ERRCODE = 'check_violation', CONSTRAINT = 'purchase_decision_needs_a_role';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "protect_purchase" BEFORE INSERT OR UPDATE ON "purchase" FOR EACH ROW EXECUTE FUNCTION protect_purchase();

-- An answer never changes, and after the order nothing about the quotes does. Waiting for the purchase first avoids a race with the order.
CREATE FUNCTION protect_quote() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  bought "purchase";
BEGIN
  SELECT * INTO bought FROM "purchase" WHERE "organizationId" = NEW."organizationId" AND "id" = NEW."purchaseId" FOR UPDATE;
  IF bought."status" IN ('ordered', 'received', 'cancelled') THEN
    RAISE EXCEPTION 'the quotes of an order cannot change' USING ERRCODE = 'check_violation', CONSTRAINT = 'quote_after_order';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."archivedAt" IS NOT NULL OR (OLD."answeredOn" IS NOT NULL AND to_jsonb(NEW) - ARRAY['archivedAt', 'updatedAt'] IS DISTINCT FROM to_jsonb(OLD) - ARRAY['archivedAt', 'updatedAt'])
      OR (NEW."purchaseId", NEW."supplierId", NEW."askedOn") IS DISTINCT FROM (OLD."purchaseId", OLD."supplierId", OLD."askedOn") THEN
      RAISE EXCEPTION 'an answer cannot change' USING ERRCODE = 'check_violation', CONSTRAINT = 'quote_is_final';
    END IF;
    IF NEW."archivedAt" IS NOT NULL AND bought."quoteId" = NEW."id" THEN
      RAISE EXCEPTION 'this quote is chosen' USING ERRCODE = 'check_violation', CONSTRAINT = 'quote_is_chosen';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "protect_quote" BEFORE INSERT OR UPDATE ON "quote" FOR EACH ROW EXECUTE FUNCTION protect_quote();

-- Only a real answer with a price can be chosen.
CREATE FUNCTION check_choice() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM "quote" q WHERE q."organizationId" = NEW."organizationId" AND q."id" = NEW."quoteId" AND q."amountMinor" IS NOT NULL AND q."archivedAt" IS NULL) THEN
    RAISE EXCEPTION 'this quote has no price' USING ERRCODE = 'check_violation', CONSTRAINT = 'purchase_choice';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "check_choice" BEFORE UPDATE OF "quoteId" ON "purchase" FOR EACH ROW WHEN (NEW."quoteId" IS NOT NULL) EXECUTE FUNCTION check_choice();

CREATE FUNCTION check_delivery() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM "purchase" WHERE "organizationId" = NEW."organizationId" AND "id" = NEW."purchaseId" AND "status" = 'ordered' FOR UPDATE) THEN
    RAISE EXCEPTION 'nothing is on its way' USING ERRCODE = 'check_violation', CONSTRAINT = 'delivery_needs_order';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "check_delivery" BEFORE INSERT ON "delivery" FOR EACH ROW EXECUTE FUNCTION check_delivery();

CREATE TRIGGER "lock_money" AFTER UPDATE OF "amountMinor" ON "quote"
  FOR EACH ROW WHEN (NEW."amountMinor" IS NOT NULL) EXECUTE FUNCTION lock_money();

-- The activity log also covers purchasing.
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

CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "supplier" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "purchase" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "quote" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT ON "delivery" FOR EACH ROW EXECUTE FUNCTION log_change();
