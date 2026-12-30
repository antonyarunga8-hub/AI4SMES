-- CreateTable
CREATE TABLE "file" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "data" BYTEA NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "file_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "file_organizationId_id_idx" ON "file"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "file" ADD CONSTRAINT "file_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot describe.
ALTER TABLE "file" ADD CONSTRAINT "file_type" CHECK ("type" IN ('image/jpeg', 'image/png', 'application/pdf'));
ALTER TABLE "file" ADD CONSTRAINT "file_size" CHECK ("size" BETWEEN 1 AND 5000000);
ALTER TABLE "file" ADD CONSTRAINT "file_name_length" CHECK (length("name") BETWEEN 1 AND 200);
ALTER TABLE "file" ADD CONSTRAINT "file_image_size" CHECK (("type" = 'application/pdf') = ("width" IS NULL) AND ("width" IS NULL) = ("height" IS NULL) AND "width" > 0 AND "height" > 0);
-- Images and PDFs are compressed already.
ALTER TABLE "file" ALTER COLUMN "data" SET STORAGE EXTERNAL;

-- Nobody can change a file, so an approved text always shows what was approved.
GRANT SELECT, INSERT, DELETE ON "file" TO ai4smes_app;

ALTER TABLE "file" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "file" FORCE ROW LEVEL SECURITY;
CREATE POLICY "own business" ON "file" TO ai4smes_app
  USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id());
CREATE POLICY "adding needs a role" ON "file" AS RESTRICTIVE FOR INSERT TO ai4smes_app WITH CHECK ((SELECT may_write()));
CREATE POLICY "deleting needs a role" ON "file" AS RESTRICTIVE FOR DELETE TO ai4smes_app
  USING ((SELECT may_manage_content()) OR ((SELECT may_write()) AND "createdById" = current_setting('app.actor_id', true)));
-- A visitor has chosen no business. They can read a file only while a published text on an open website shows it.
CREATE POLICY "visitors" ON "file" FOR SELECT TO ai4smes_app
  USING (current_organization_id() IS NULL AND EXISTS (
    SELECT FROM "publication" p WHERE p."organizationId" = "file"."organizationId" AND position("file"."id"::text IN p."body") > 0
  ));

CREATE FUNCTION check_new_file() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  NEW."size" := octet_length(NEW."data");
  -- Two uploads at the same moment wait for each other, so together they cannot pass the limit.
  PERFORM pg_advisory_xact_lock(hashtextextended('file ' || NEW."organizationId", 0));
  IF NEW."size" + (SELECT coalesce(sum("size"), 0) FROM "file" WHERE "organizationId" = NEW."organizationId") > 100000000 THEN
    RAISE EXCEPTION 'the storage of this business is full' USING ERRCODE = 'check_violation', CONSTRAINT = 'file_storage_full';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "check_new_file" BEFORE INSERT ON "file" FOR EACH ROW EXECUTE FUNCTION check_new_file();

CREATE FUNCTION keep_used_files() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF EXISTS (SELECT FROM "content" WHERE "organizationId" = OLD."organizationId" AND position(OLD."id"::text IN "body") > 0)
    OR EXISTS (SELECT FROM "publication" WHERE "organizationId" = OLD."organizationId" AND position(OLD."id"::text IN "body") > 0) THEN
    RAISE EXCEPTION 'a text still shows this file' USING ERRCODE = 'check_violation', CONSTRAINT = 'file_in_use';
  END IF;
  RETURN OLD;
END
$$;

CREATE TRIGGER "keep_used_files" BEFORE DELETE ON "file" FOR EACH ROW EXECUTE FUNCTION keep_used_files();

-- The general log function would copy the whole file into memory as text.
CREATE FUNCTION log_file() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  actor text := NULLIF(current_setting('app.actor_id', true), '');
  item "file" := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
  INSERT INTO "audit_event" ("organizationId", "actorType", "actorId", "action", "entityType", "entityId", "changedFields")
  VALUES (item."organizationId", CASE WHEN actor IS NULL THEN 'system' ELSE 'user' END::"actorType", actor,
    CASE WHEN TG_OP = 'DELETE' THEN 'file.deleted' ELSE 'file.created' END, 'file', item."id"::text, '{}');
  RETURN NULL;
END
$$;

CREATE TRIGGER "log_file" AFTER INSERT OR DELETE ON "file" FOR EACH ROW EXECUTE FUNCTION log_file();
