-- CreateTable
CREATE TABLE "company" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "website" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "city" TEXT,
    "countryCode" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contact" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "jobTitle" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "source" TEXT,
    "companyId" UUID,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deal" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'discovery',
    "amountMinor" BIGINT,
    "currency" CHAR(3),
    "expectedClose" DATE,
    "closedAt" TIMESTAMPTZ,
    "lostReason" TEXT,
    "source" TEXT,
    "ownerId" TEXT,
    "importKey" TEXT,
    "companyId" UUID,
    "contactId" UUID,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "deal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "dueOn" DATE,
    "doneAt" TIMESTAMPTZ,
    "assigneeId" TEXT,
    "companyId" UUID,
    "contactId" UUID,
    "dealId" UUID,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "note" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organizationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "companyId" UUID,
    "contactId" UUID,
    "dealId" UUID,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "money_lock" (
    "organizationId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "money_lock_pkey" PRIMARY KEY ("organizationId")
);

-- CreateIndex
CREATE INDEX "company_organizationId_name_idx" ON "company"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "company_organizationId_id_key" ON "company"("organizationId", "id");

-- CreateIndex
CREATE INDEX "contact_organizationId_name_idx" ON "contact"("organizationId", "name");

-- CreateIndex
CREATE INDEX "contact_organizationId_companyId_idx" ON "contact"("organizationId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "contact_organizationId_id_key" ON "contact"("organizationId", "id");

-- CreateIndex
CREATE INDEX "deal_organizationId_stage_idx" ON "deal"("organizationId", "stage");

-- CreateIndex
CREATE INDEX "deal_organizationId_companyId_idx" ON "deal"("organizationId", "companyId");

-- CreateIndex
CREATE INDEX "deal_organizationId_contactId_idx" ON "deal"("organizationId", "contactId");

-- CreateIndex
CREATE UNIQUE INDEX "deal_organizationId_id_key" ON "deal"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "deal_organizationId_importKey_key" ON "deal"("organizationId", "importKey");

-- CreateIndex
CREATE INDEX "task_organizationId_dueOn_idx" ON "task"("organizationId", "dueOn");

-- CreateIndex
CREATE INDEX "task_organizationId_companyId_idx" ON "task"("organizationId", "companyId");

-- CreateIndex
CREATE INDEX "task_organizationId_contactId_idx" ON "task"("organizationId", "contactId");

-- CreateIndex
CREATE INDEX "task_organizationId_dealId_idx" ON "task"("organizationId", "dealId");

-- CreateIndex
CREATE INDEX "note_organizationId_companyId_idx" ON "note"("organizationId", "companyId");

-- CreateIndex
CREATE INDEX "note_organizationId_contactId_idx" ON "note"("organizationId", "contactId");

-- CreateIndex
CREATE INDEX "note_organizationId_dealId_idx" ON "note"("organizationId", "dealId");

-- AddForeignKey
ALTER TABLE "company" ADD CONSTRAINT "company_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact" ADD CONSTRAINT "contact_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact" ADD CONSTRAINT "contact_organizationId_companyId_fkey" FOREIGN KEY ("organizationId", "companyId") REFERENCES "company"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deal" ADD CONSTRAINT "deal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deal" ADD CONSTRAINT "deal_organizationId_companyId_fkey" FOREIGN KEY ("organizationId", "companyId") REFERENCES "company"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deal" ADD CONSTRAINT "deal_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task" ADD CONSTRAINT "task_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task" ADD CONSTRAINT "task_organizationId_companyId_fkey" FOREIGN KEY ("organizationId", "companyId") REFERENCES "company"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task" ADD CONSTRAINT "task_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task" ADD CONSTRAINT "task_organizationId_dealId_fkey" FOREIGN KEY ("organizationId", "dealId") REFERENCES "deal"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "note" ADD CONSTRAINT "note_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "note" ADD CONSTRAINT "note_organizationId_companyId_fkey" FOREIGN KEY ("organizationId", "companyId") REFERENCES "company"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "note" ADD CONSTRAINT "note_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "note" ADD CONSTRAINT "note_organizationId_dealId_fkey" FOREIGN KEY ("organizationId", "dealId") REFERENCES "deal"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "money_lock" ADD CONSTRAINT "money_lock_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot describe.
ALTER TABLE "company" ADD CONSTRAINT "company_name_length" CHECK (length("name") BETWEEN 1 AND 200);
ALTER TABLE "contact" ADD CONSTRAINT "contact_name_length" CHECK (length("name") BETWEEN 1 AND 200);
ALTER TABLE "deal" ADD CONSTRAINT "deal_name_length" CHECK (length("name") BETWEEN 1 AND 200);
ALTER TABLE "task" ADD CONSTRAINT "task_name_length" CHECK (length("name") BETWEEN 1 AND 200);
ALTER TABLE "deal" ADD CONSTRAINT "deal_stage_known" CHECK ("stage" IN ('discovery', 'qualified', 'negotiation', 'won', 'lost'));
ALTER TABLE "deal" ADD CONSTRAINT "deal_closed_matches_stage" CHECK (("closedAt" IS NOT NULL) = ("stage" IN ('won', 'lost')));
ALTER TABLE "deal" ADD CONSTRAINT "deal_amount_has_currency" CHECK (("amountMinor" IS NULL) = ("currency" IS NULL));
ALTER TABLE "deal" ADD CONSTRAINT "deal_amount_not_negative" CHECK ("amountMinor" >= 0);
ALTER TABLE "deal" ADD CONSTRAINT "deal_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "task" ADD CONSTRAINT "task_one_subject" CHECK (num_nonnulls("companyId", "contactId", "dealId") <= 1);
ALTER TABLE "note" ADD CONSTRAINT "note_one_subject" CHECK (num_nonnulls("companyId", "contactId", "dealId") = 1);
ALTER TABLE "note" ADD CONSTRAINT "note_kind_known" CHECK ("kind" IN ('note', 'call', 'meeting', 'email', 'message'));

-- Only the business account works with these records, one business at a time. Nobody may delete them.
GRANT SELECT, INSERT, UPDATE ON "company", "contact", "deal", "task", "note" TO ai4smes_app;
GRANT SELECT, INSERT ON "money_lock" TO ai4smes_app;
GRANT SELECT ON "money_lock" TO ai4smes_login;

ALTER TABLE "company" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "company" FORCE ROW LEVEL SECURITY;
ALTER TABLE "contact" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contact" FORCE ROW LEVEL SECURITY;
ALTER TABLE "deal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deal" FORCE ROW LEVEL SECURITY;
ALTER TABLE "task" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "task" FORCE ROW LEVEL SECURITY;
ALTER TABLE "note" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "note" FORCE ROW LEVEL SECURITY;
ALTER TABLE "money_lock" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "money_lock" FORCE ROW LEVEL SECURITY;

CREATE POLICY "own business" ON "company" TO ai4smes_app
  USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id());
CREATE POLICY "own business" ON "contact" TO ai4smes_app
  USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id());
CREATE POLICY "own business" ON "deal" TO ai4smes_app
  USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id());
CREATE POLICY "own business" ON "task" TO ai4smes_app
  USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id());
CREATE POLICY "own business" ON "note" TO ai4smes_app
  USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id());
CREATE POLICY "own business" ON "money_lock" TO ai4smes_app
  USING ("organizationId" = current_organization_id()) WITH CHECK ("organizationId" = current_organization_id());
CREATE POLICY "login" ON "money_lock" FOR SELECT TO ai4smes_login USING (true);

-- The first amount fixes the currency of the business.
-- If both happen at the same moment, saved amounts are still right: each one names its own currency.
CREATE FUNCTION lock_money() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  INSERT INTO "money_lock" ("organizationId") VALUES (NEW."organizationId") ON CONFLICT DO NOTHING;
  RETURN NULL;
END
$$;

CREATE TRIGGER "lock_money" AFTER INSERT OR UPDATE OF "amountMinor" ON "deal"
  FOR EACH ROW WHEN (NEW."amountMinor" IS NOT NULL) EXECUTE FUNCTION lock_money();

CREATE FUNCTION keep_currency() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF NEW."currency" <> OLD."currency" AND EXISTS (SELECT FROM "money_lock" WHERE "organizationId" = OLD."id") THEN
    RAISE EXCEPTION 'the currency is fixed once an amount is saved' USING ERRCODE = 'check_violation', CONSTRAINT = 'organization_currency_fixed';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "keep_currency" BEFORE UPDATE OF "currency" ON "organization"
  FOR EACH ROW EXECUTE FUNCTION keep_currency();

-- The activity log also covers the new records.
CREATE OR REPLACE FUNCTION log_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  actor text := NULLIF(current_setting('app.actor_id', true), '');
  item jsonb := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
  business text := CASE WHEN TG_TABLE_NAME = 'organization' THEN item->>'id' ELSE item->>'organizationId' END;
  -- A membership is recorded under the person's id, which still means something after they leave.
  subject text := CASE WHEN TG_TABLE_NAME = 'member' THEN item->>'userId' ELSE item->>'id' END;
  changed text[] := '{}';
  what text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT coalesce(array_agg(n.key ORDER BY n.key), '{}') INTO changed
      FROM jsonb_each(to_jsonb(NEW)) n WHERE n.key <> 'updatedAt' AND n.value IS DISTINCT FROM to_jsonb(OLD) -> n.key;
    IF changed = '{}' THEN RETURN NULL; END IF;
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
    ELSE 'updated'
  END;

  INSERT INTO "audit_event" ("organizationId", "actorType", "actorId", "action", "entityType", "entityId", "changedFields")
  VALUES (business, CASE WHEN actor IS NULL THEN 'system' ELSE 'user' END::"actorType", actor, TG_TABLE_NAME || '.' || what, TG_TABLE_NAME, subject, changed);
  RETURN NULL;
END
$$;

CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "company" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "contact" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "deal" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "task" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "note" FOR EACH ROW EXECUTE FUNCTION log_change();
