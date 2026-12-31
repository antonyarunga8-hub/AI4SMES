-- AlterTable
ALTER TABLE "post" ADD COLUMN     "images" UUID[] DEFAULT ARRAY[]::UUID[];

-- Prisma describes a list without saying that it is never NULL.

ALTER TABLE "post" ALTER COLUMN "images" SET NOT NULL;
ALTER TABLE "post" ADD CONSTRAINT "post_images_number" CHECK (cardinality("images") <= 10);

-- Every image is a different picture of the same business.
CREATE FUNCTION check_images() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  -- Someone may be deleting one of these files. One of the two waits here, and then sees what the other did.
  PERFORM pg_advisory_xact_lock(hashtextextended('file ' || NEW."organizationId", 0));
  IF (SELECT count(*) FROM "file" WHERE "organizationId" = NEW."organizationId" AND "id" = ANY (NEW."images") AND "type" <> 'application/pdf') <> cardinality(NEW."images") THEN
    RAISE EXCEPTION 'one of these images does not exist' USING ERRCODE = 'check_violation', CONSTRAINT = 'post_images_exist';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "check_images" BEFORE INSERT OR UPDATE OF "images" ON "post"
  FOR EACH ROW WHEN (cardinality(NEW."images") > 0) EXECUTE FUNCTION check_images();

CREATE OR REPLACE FUNCTION keep_used_files() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('file ' || OLD."organizationId", 0));
  IF EXISTS (SELECT FROM "content" WHERE "organizationId" = OLD."organizationId" AND position(OLD."id"::text IN "body") > 0)
    OR EXISTS (SELECT FROM "publication" WHERE "organizationId" = OLD."organizationId" AND position(OLD."id"::text IN "body") > 0)
    OR EXISTS (SELECT FROM "post" WHERE "organizationId" = OLD."organizationId" AND OLD."id" = ANY ("images")) THEN
    RAISE EXCEPTION 'a text or post still shows this file' USING ERRCODE = 'check_violation', CONSTRAINT = 'file_in_use';
  END IF;
  RETURN OLD;
END
$$;

-- An approval belongs to the images too.
CREATE OR REPLACE FUNCTION protect_post() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."status" := 'draft';
  ELSIF (NEW."channel", NEW."format", NEW."text", NEW."callToAction", NEW."hashtags", NEW."images") IS DISTINCT FROM (OLD."channel", OLD."format", OLD."text", OLD."callToAction", OLD."hashtags", OLD."images") THEN
    IF OLD."status" = 'posted' THEN
      RAISE EXCEPTION 'a posted text cannot change' USING ERRCODE = 'check_violation', CONSTRAINT = 'post_is_final';
    END IF;
    NEW."status" := 'draft';
  ELSIF NEW."status" <> OLD."status" THEN
    IF 'posted' IN (NEW."status", OLD."status") THEN
      IF 'approved' NOT IN (NEW."status", OLD."status") THEN
        RAISE EXCEPTION 'only an approved post can be posted' USING ERRCODE = 'check_violation', CONSTRAINT = 'post_needs_approval';
      END IF;
    ELSIF 'approved' IN (NEW."status", OLD."status") AND NOT may_manage_content() THEN
      RAISE EXCEPTION 'this role cannot decide about posts' USING ERRCODE = 'check_violation', CONSTRAINT = 'post_decision_needs_a_role';
    END IF;
  END IF;
  IF NEW."status" <> 'posted' THEN
    NEW."postedOn" := NULL;
    NEW."postedLink" := NULL;
    NEW."postedById" := NULL;
  ELSIF OLD."status" <> 'posted' THEN
    NEW."postedById" := NULLIF(current_setting('app.actor_id', true), '');
  ELSE
    NEW."postedById" := OLD."postedById";
  END IF;
  IF NEW."measuredOn" IS NULL THEN
    NEW."measuredById" := NULL;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW."measuredById" := CASE
      WHEN (NEW."reach", NEW."reactions", NEW."clicks", NEW."enquiries", NEW."measuredOn") IS DISTINCT FROM (OLD."reach", OLD."reactions", OLD."clicks", OLD."enquiries", OLD."measuredOn") THEN NULLIF(current_setting('app.actor_id', true), '')
      ELSE OLD."measuredById" END;
  END IF;
  RETURN NEW;
END
$$;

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
