-- Only the name of a business can change for now.
REVOKE UPDATE ON "organization" FROM ai4smes_login;
GRANT UPDATE ("name") ON "organization" TO ai4smes_login;

-- Nobody may delete a person yet, for the same reason as a business. It would also remove their memberships.
REVOKE DELETE ON "user" FROM ai4smes_login;

-- A business never loses its only owner.
-- Locking the business first makes simultaneous changes wait, so two owners cannot both leave at once.
CREATE FUNCTION keep_an_owner() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF OLD."role" = 'owner' AND (TG_OP = 'DELETE' OR NEW."role" <> 'owner' OR NEW."organizationId" <> OLD."organizationId") THEN
    PERFORM FROM "organization" WHERE "id" = OLD."organizationId" FOR NO KEY UPDATE;
    IF NOT EXISTS (SELECT FROM "member" WHERE "organizationId" = OLD."organizationId" AND "role" = 'owner' AND "id" <> OLD."id") THEN
      RAISE EXCEPTION 'a business must keep at least one owner' USING ERRCODE = 'check_violation', CONSTRAINT = 'member_keep_an_owner';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;

CREATE TRIGGER "keep_an_owner" BEFORE UPDATE OR DELETE ON "member"
  FOR EACH ROW EXECUTE FUNCTION keep_an_owner();

-- The database writes these log entries itself, so a change and its entry are always saved together.
-- The server names the person in app.actor_id. Without one, the entry says "system".
CREATE FUNCTION log_change() RETURNS trigger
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
      FROM jsonb_each(to_jsonb(NEW)) n WHERE n.value IS DISTINCT FROM to_jsonb(OLD) -> n.key;
    IF changed = '{}' THEN RETURN NULL; END IF;
  END IF;

  what := CASE TG_TABLE_NAME || ' ' || TG_OP
    WHEN 'organization INSERT' THEN 'created'
    WHEN 'member INSERT' THEN 'joined'
    WHEN 'member DELETE' THEN CASE WHEN actor = subject THEN 'left' ELSE 'removed' END
    WHEN 'invitation INSERT' THEN 'created'
    WHEN 'invitation UPDATE' THEN CASE WHEN 'status' = ANY (changed) THEN item->>'status' ELSE 'updated' END
    ELSE lower(TG_OP) || 'd'
  END;

  INSERT INTO "audit_event" ("organizationId", "actorType", "actorId", "action", "entityType", "entityId", "changedFields")
  VALUES (business, CASE WHEN actor IS NULL THEN 'system' ELSE 'user' END::"actorType", actor, TG_TABLE_NAME || '.' || what, TG_TABLE_NAME, subject, changed);
  RETURN NULL;
END
$$;

CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "organization" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE OR DELETE ON "member" FOR EACH ROW EXECUTE FUNCTION log_change();
CREATE TRIGGER "log_change" AFTER INSERT OR UPDATE ON "invitation" FOR EACH ROW EXECUTE FUNCTION log_change();
