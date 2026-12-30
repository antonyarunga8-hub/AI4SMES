-- AlterTable
ALTER TABLE "invoice" ADD COLUMN     "importKey" TEXT,
ALTER COLUMN "dueOn" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "invoice_organizationId_importKey_key" ON "invoice"("organizationId", "importKey");


-- Only an invoice brought over from elsewhere may lack a due date. It is never a draft.
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_draft_has_due_date" CHECK ("dueOn" IS NOT NULL OR "issuedAt" IS NOT NULL);

-- As before, but the import key may change too: a void invoice gives it up, so that it can be brought over again.
CREATE OR REPLACE FUNCTION protect_invoice() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  may_change text[] := ARRAY['paidMinor', 'voidedAt', 'voidReason', 'importKey', 'updatedAt'];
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
