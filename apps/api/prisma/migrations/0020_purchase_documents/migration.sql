-- AlterTable
ALTER TABLE "expense" ADD COLUMN     "purchaseId" UUID;

-- CreateTable
CREATE TABLE "document" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "supplierId" UUID,
    "purchaseId" UUID,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "validUntil" DATE,
    "type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "document_organizationId_supplierId_idx" ON "document"("organizationId", "supplierId");

-- CreateIndex
CREATE INDEX "document_organizationId_purchaseId_idx" ON "document"("organizationId", "purchaseId");

-- CreateIndex
CREATE INDEX "document_organizationId_validUntil_idx" ON "document"("organizationId", "validUntil");

-- CreateIndex
CREATE INDEX "expense_organizationId_purchaseId_idx" ON "expense"("organizationId", "purchaseId");

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_organizationId_purchaseId_fkey" FOREIGN KEY ("organizationId", "purchaseId") REFERENCES "purchase"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "supplier"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_organizationId_purchaseId_fkey" FOREIGN KEY ("organizationId", "purchaseId") REFERENCES "purchase"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Rules Prisma cannot describe.
ALTER TABLE "document" ADD CONSTRAINT "document_one_subject" CHECK (num_nonnulls("supplierId", "purchaseId") = 1);
ALTER TABLE "document" ADD CONSTRAINT "document_kind_known" CHECK ("kind" IN ('contract', 'quote', 'order', 'delivery', 'invoice', 'certificate', 'other'));
ALTER TABLE "document" ADD CONSTRAINT "document_type" CHECK ("type" IN ('image/jpeg', 'image/png', 'application/pdf'));
ALTER TABLE "document" ADD CONSTRAINT "document_size" CHECK ("size" BETWEEN 1 AND 5000000);
ALTER TABLE "document" ADD CONSTRAINT "document_name_length" CHECK (length("name") BETWEEN 1 AND 200);
-- Images and PDFs are compressed already.
ALTER TABLE "document" ALTER COLUMN "data" SET STORAGE EXTERNAL;

-- Nobody can change a document. No rule for visitors, so it can never be public.
GRANT SELECT, INSERT, DELETE ON "document" TO ai4smes_app;

ALTER TABLE "document" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "document" FORCE ROW LEVEL SECURITY;
CREATE POLICY "own business" ON "document" TO ai4smes_app
  USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id());
CREATE POLICY "adding needs a role" ON "document" AS RESTRICTIVE FOR INSERT TO ai4smes_app
  WITH CHECK ((SELECT may_write()) AND "createdById" = current_setting('app.actor_id', true));
CREATE POLICY "deleting needs a role" ON "document" AS RESTRICTIVE FOR DELETE TO ai4smes_app
  USING ((SELECT may_manage_purchasing()) OR ((SELECT may_write()) AND "createdById" = current_setting('app.actor_id', true)));

-- Files and documents share one storage limit. The function now serves both tables.
CREATE OR REPLACE FUNCTION check_new_file() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  NEW."size" := octet_length(NEW."data");
  -- Two uploads at the same moment wait for each other, so together they cannot pass the limit.
  PERFORM pg_advisory_xact_lock(hashtextextended('file ' || NEW."organizationId", 0));
  IF NEW."size" + (SELECT coalesce(sum("size"), 0) FROM "file" WHERE "organizationId" = NEW."organizationId")
    + (SELECT coalesce(sum("size"), 0) FROM "document" WHERE "organizationId" = NEW."organizationId") > 100000000 THEN
    RAISE EXCEPTION 'the storage of this business is full' USING ERRCODE = 'check_violation', CONSTRAINT = 'file_storage_full';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "check_new_file" BEFORE INSERT ON "document" FOR EACH ROW EXECUTE FUNCTION check_new_file();

-- The general log function would copy the whole document into memory as text.
CREATE FUNCTION log_document() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  actor text := NULLIF(current_setting('app.actor_id', true), '');
  item "document" := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
  INSERT INTO "audit_event" ("organizationId", "actorType", "actorId", "action", "entityType", "entityId", "changedFields")
  VALUES (item."organizationId", CASE WHEN actor IS NULL THEN 'system' ELSE 'user' END::"actorType", actor,
    CASE WHEN TG_OP = 'DELETE' THEN 'document.deleted' ELSE 'document.created' END, 'document', item."id"::text, '{}');
  RETURN NULL;
END
$$;

CREATE TRIGGER "log_document" AFTER INSERT OR DELETE ON "document" FOR EACH ROW EXECUTE FUNCTION log_document();

-- Money is paid for something that was ordered.
CREATE FUNCTION check_expense_purchase() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM "purchase" WHERE "organizationId" = NEW."organizationId" AND "id" = NEW."purchaseId" AND "number" IS NOT NULL) THEN
    RAISE EXCEPTION 'this purchase was not ordered yet' USING ERRCODE = 'check_violation', CONSTRAINT = 'expense_purchase_was_ordered';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "check_expense_purchase" BEFORE INSERT OR UPDATE OF "purchaseId" ON "expense"
  FOR EACH ROW WHEN (NEW."purchaseId" IS NOT NULL) EXECUTE FUNCTION check_expense_purchase();
