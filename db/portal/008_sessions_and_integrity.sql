-- M12: server-side session revocation, and the database guarantees for review findings F14 and F16
-- (docs/SECURITY-REVIEW.md). Append-only: earlier files are not edited (checksummed by scripts/portal-migrate.ts).

-- Sessions ---------------------------------------------------------------------------------------------------------
-- The sealed cookie names a session id; every request re-resolves the principal THROUGH a live session row, so signing
-- out (or "sign out everywhere") refuses a copied cookie at once instead of at the cookie's 8-hour expiry.
-- portal_app has no grant on the table (no SELECT, INSERT, UPDATE or DELETE) and RLS is forced: it reaches sessions
-- only through the three SECURITY DEFINER functions below, which are keyed by subject AND session id.
CREATE TABLE portal.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_id uuid NOT NULL REFERENCES portal.principals(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_reason text CHECK (revoked_reason IN ('sign_out', 'sign_out_everywhere')),
  CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL))
);
CREATE INDEX sessions_principal_live_idx ON portal.sessions (principal_id) WHERE revoked_at IS NULL;
ALTER TABLE portal.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal.sessions FORCE ROW LEVEL SECURITY;
-- Only the table owner (the role the definer functions run as) passes the policy; portal_app never does.
CREATE POLICY owner_functions_only ON portal.sessions
  USING (current_user = (SELECT r.rolname FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE c.oid = 'portal.sessions'::regclass))
  WITH CHECK (current_user = (SELECT r.rolname FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE c.oid = 'portal.sessions'::regclass));
REVOKE ALL ON portal.sessions FROM PUBLIC;
REVOKE ALL ON portal.sessions FROM portal_app;

-- Open a session for a provisioned principal; NULL when the subject is unknown. Lifetime 1 minute to 24 hours.
CREATE OR REPLACE FUNCTION portal.open_session(p_subject text, p_ttl_seconds int) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = portal, pg_temp AS $$
DECLARE pid uuid; sid uuid;
BEGIN
  IF p_ttl_seconds IS NULL OR p_ttl_seconds < 60 OR p_ttl_seconds > 86400 THEN
    RAISE EXCEPTION 'session lifetime out of range' USING ERRCODE = 'P0001';
  END IF;
  SELECT id INTO pid FROM portal.principals WHERE subject = p_subject;
  IF NOT FOUND THEN RETURN NULL; END IF;
  -- Housekeeping: this principal's sessions that ended more than a day ago.
  DELETE FROM portal.sessions WHERE principal_id = pid AND (expires_at < now() - interval '1 day' OR revoked_at < now() - interval '1 day');
  INSERT INTO portal.sessions (principal_id, expires_at) VALUES (pid, now() + make_interval(secs => p_ttl_seconds)) RETURNING id INTO sid;
  RETURN sid;
END $$;

-- Revoke the caller's own session; with p_everywhere, every live session of the same principal. Keyed by subject AND a
-- session of that subject, so knowing a subject alone revokes nothing. Returns the number of sessions revoked.
CREATE OR REPLACE FUNCTION portal.revoke_session(p_subject text, p_session uuid, p_everywhere boolean) RETURNS int
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = portal, pg_temp AS $$
DECLARE pid uuid; n int;
BEGIN
  SELECT s.principal_id INTO pid FROM portal.sessions s JOIN portal.principals p ON p.id = s.principal_id
    WHERE s.id = p_session AND p.subject = p_subject AND s.revoked_at IS NULL;
  IF NOT FOUND THEN RETURN 0; END IF;
  UPDATE portal.sessions SET revoked_at = now(), revoked_reason = CASE WHEN p_everywhere THEN 'sign_out_everywhere' ELSE 'sign_out' END
    WHERE revoked_at IS NULL AND (id = p_session OR (p_everywhere AND principal_id = pid));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- Identity resolution now needs a live session: same columns as the 1-argument resolver of 001, which is dropped so no
-- code path can resolve a principal from a subject alone any more.
CREATE OR REPLACE FUNCTION portal.resolve_principal(p_subject text, p_session uuid)
RETURNS TABLE (principal_id uuid, display_name text, kind text, roles text[], preferences jsonb, org_ids uuid[], journey_ids uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = portal, pg_temp AS $$
  SELECT p.id, p.display_name, p.kind, p.roles, p.preferences,
    COALESCE((SELECT array_agg(DISTINCT m.org_id) FROM portal.memberships m WHERE m.principal_id = p.id AND (m.expires_at IS NULL OR m.expires_at > now())), ARRAY[]::uuid[]),
    COALESCE((SELECT array_agg(g.journey_id) FROM portal.journey_grants g WHERE g.principal_id = p.id AND (g.expires_at IS NULL OR g.expires_at > now())), ARRAY[]::uuid[])
  FROM portal.principals p JOIN portal.sessions s ON s.principal_id = p.id
  WHERE p.subject = p_subject AND s.id = p_session AND s.revoked_at IS NULL AND s.expires_at > now()
$$;
DROP FUNCTION portal.resolve_principal(text);

REVOKE ALL ON FUNCTION portal.open_session(text, int), portal.revoke_session(text, uuid, boolean), portal.resolve_principal(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION portal.open_session(text, int), portal.revoke_session(text, uuid, boolean), portal.resolve_principal(text, uuid) TO portal_app;

-- F14: at most one live proposal per journey (a declined or withdrawn one may sit beside a new draft) --------------------
CREATE UNIQUE INDEX proposals_one_live ON portal.proposals (journey_id) WHERE status NOT IN ('rejected', 'withdrawn');

-- F16: one engagement interaction per person, kind and decision (recordInteraction inserts ON CONFLICT DO NOTHING) -------
CREATE UNIQUE INDEX journey_events_interaction_once ON portal.journey_events (actor, event, (data->>'correlationId'))
  WHERE event IN ('engagement_clicked', 'engagement_dismissed', 'engagement_completed') AND data ? 'correlationId';
