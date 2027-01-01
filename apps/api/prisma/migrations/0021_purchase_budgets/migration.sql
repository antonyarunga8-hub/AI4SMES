-- AlterTable
ALTER TABLE "purchase" ADD COLUMN     "budgetId" UUID;

-- CreateTable
CREATE TABLE "purchase_budget" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "purchase_budget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "purchase_budget_organizationId_id_key" ON "purchase_budget"("organizationId", "id");

-- CreateIndex
CREATE INDEX "purchase_organizationId_budgetId_idx" ON "purchase"("organizationId", "budgetId");

-- CreateIndex
CREATE INDEX "purchase_organizationId_orderedAt_idx" ON "purchase"("organizationId", "orderedAt");

-- AddForeignKey
ALTER TABLE "purchase_budget" ADD CONSTRAINT "purchase_budget_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_organizationId_budgetId_fkey" FOREIGN KEY ("organizationId", "budgetId") REFERENCES "purchase_budget"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Rules Prisma cannot describe.
ALTER TABLE "purchase_budget" ADD CONSTRAINT "purchase_budget_name_length" CHECK (length("name") BETWEEN 1 AND 200);
ALTER TABLE "purchase_budget" ADD CONSTRAINT "purchase_budget_amount_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "purchase_budget" ADD CONSTRAINT "purchase_budget_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "purchase_budget" ADD CONSTRAINT "purchase_budget_days" CHECK ("endsOn" >= "startsOn");

GRANT SELECT, INSERT, UPDATE ON "purchase_budget" TO ai4smes_app;

ALTER TABLE "purchase_budget" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_budget" FORCE ROW LEVEL SECURITY;
CREATE POLICY "own business" ON "purchase_budget" TO ai4smes_app
  USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id());
CREATE POLICY "adding needs a role" ON "purchase_budget" AS RESTRICTIVE FOR INSERT TO ai4smes_app WITH CHECK ((SELECT may_manage_purchasing()));
CREATE POLICY "changing needs a role" ON "purchase_budget" AS RESTRICTIVE FOR UPDATE TO ai4smes_app USING (true) WITH CHECK ((SELECT may_manage_purchasing()));

-- Its purchases are added up in this currency.
CREATE FUNCTION protect_purchase_budget() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF NEW."currency" <> OLD."currency" THEN
    RAISE EXCEPTION 'the currency of a budget cannot change' USING ERRCODE = 'check_violation', CONSTRAINT = 'purchase_budget_currency_is_final';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "protect_purchase_budget" BEFORE UPDATE ON "purchase_budget" FOR EACH ROW EXECUTE FUNCTION protect_purchase_budget();
CREATE TRIGGER "lock_money" AFTER INSERT ON "purchase_budget" FOR EACH ROW EXECUTE FUNCTION lock_money();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "purchase_budget" FOR EACH ROW EXECUTE FUNCTION log_change();

-- The budget is no part of the order, so it can be corrected later. Only the first IF is new.
CREATE OR REPLACE FUNCTION protect_purchase() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."status" := 'draft';
    NEW."quoteId" := NULL;
    RETURN NEW;
  END IF;
  IF NEW."budgetId" IS DISTINCT FROM OLD."budgetId" AND to_jsonb(NEW) - ARRAY['budgetId', 'updatedAt'] = to_jsonb(OLD) - ARRAY['budgetId', 'updatedAt'] THEN
    IF OLD."status" <> 'draft' AND NOT may_manage_purchasing() THEN
      RAISE EXCEPTION 'this role cannot decide about purchases' USING ERRCODE = 'check_violation', CONSTRAINT = 'purchase_decision_needs_a_role';
    END IF;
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
