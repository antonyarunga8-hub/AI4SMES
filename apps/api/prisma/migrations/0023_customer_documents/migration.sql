-- AlterTable
ALTER TABLE "document" ADD COLUMN     "companyId" UUID,
ADD COLUMN     "contactId" UUID;

-- CreateIndex
CREATE INDEX "document_organizationId_companyId_idx" ON "document"("organizationId", "companyId");

-- CreateIndex
CREATE INDEX "document_organizationId_contactId_idx" ON "document"("organizationId", "contactId");

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_organizationId_companyId_fkey" FOREIGN KEY ("organizationId", "companyId") REFERENCES "company"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot describe.
ALTER TABLE "document" DROP CONSTRAINT "document_one_subject";
ALTER TABLE "document" ADD CONSTRAINT "document_one_subject" CHECK (num_nonnulls("supplierId", "purchaseId", "companyId", "contactId") = 1);

CREATE FUNCTION may_manage_records() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT EXISTS (
      SELECT FROM "member"
      WHERE "organizationId" = current_organization_id() AND "userId" = current_setting('app.actor_id', true) AND "role" IN ('owner', 'admin', 'sales_manager')
    )
  $$;

-- Those who look after customers also look after their documents.
DROP POLICY "deleting needs a role" ON "document";
CREATE POLICY "deleting needs a role" ON "document" AS RESTRICTIVE FOR DELETE TO ai4smes_app
  USING (
    (("supplierId" IS NOT NULL OR "purchaseId" IS NOT NULL) AND (SELECT may_manage_purchasing()))
    OR (("companyId" IS NOT NULL OR "contactId" IS NOT NULL) AND (SELECT may_manage_records()))
    OR ((SELECT may_write()) AND "createdById" = current_setting('app.actor_id', true))
  );

-- A document still cannot be changed. It only follows its customer when two records are merged.
GRANT UPDATE ("companyId", "contactId") ON "document" TO ai4smes_app;
CREATE POLICY "moving needs a role" ON "document" AS RESTRICTIVE FOR UPDATE TO ai4smes_app
  USING ((SELECT may_manage_records())) WITH CHECK ((SELECT may_manage_records()));

CREATE FUNCTION check_document_move() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF NEW."companyId" IS DISTINCT FROM OLD."companyId"
    AND NOT EXISTS (SELECT FROM "company" WHERE "organizationId" = OLD."organizationId" AND "id" = OLD."companyId" AND "mergedIntoId" = NEW."companyId")
  OR NEW."contactId" IS DISTINCT FROM OLD."contactId"
    AND NOT EXISTS (SELECT FROM "contact" WHERE "organizationId" = OLD."organizationId" AND "id" = OLD."contactId" AND "mergedIntoId" = NEW."contactId") THEN
    RAISE EXCEPTION 'a document moves only when its customer is merged' USING ERRCODE = 'check_violation', CONSTRAINT = 'document_follows_merge';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "check_document_move" BEFORE UPDATE ON "document" FOR EACH ROW EXECUTE FUNCTION check_document_move();
