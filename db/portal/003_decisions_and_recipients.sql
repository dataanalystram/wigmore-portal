-- 1) Decisions made outside any organisation (a first visit, an administrator's simulation) are still recorded
--    (board 06: "always record"), attributed to the acting principal only and visible only to them.
DROP POLICY tenant ON portal.decision_logs;
CREATE POLICY tenant ON portal.decision_logs
  USING (org_id = ANY(portal.current_org_ids()) OR journey_id = ANY(portal.current_journey_ids())
         OR (org_id IS NULL AND journey_id IS NULL AND actor = portal.current_principal()))
  WITH CHECK (org_id = ANY(portal.current_org_ids()) OR journey_id = ANY(portal.current_journey_ids())
         OR (org_id IS NULL AND journey_id IS NULL AND actor = portal.current_principal()));

-- 2) Recipients for internal notifications: principals holding a relation to an org the caller can already see.
CREATE OR REPLACE FUNCTION portal.org_people(p_org uuid, p_relation text) RETURNS TABLE (principal_id uuid, display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = portal, pg_temp AS $$
  SELECT p.id, p.display_name FROM portal.memberships m JOIN portal.principals p ON p.id = m.principal_id
  WHERE m.org_id = p_org AND m.relation = p_relation AND (m.expires_at IS NULL OR m.expires_at > now())
    AND p_org = ANY(portal.current_org_ids())
$$;
-- 3) Communication preference of a journey's creator, for channel eligibility (preference only; no other profile data).
CREATE OR REPLACE FUNCTION portal.journey_contact(p_journey uuid) RETURNS TABLE (principal_id uuid, display_name text, service_email boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = portal, pg_temp AS $$
  SELECT p.id, p.display_name, COALESCE((p.preferences->>'serviceEmail')::boolean, false)
  FROM portal.journeys j JOIN portal.principals p ON p.id = j.created_by
  WHERE j.id = p_journey AND j.org_id = ANY(portal.current_org_ids())
$$;
GRANT EXECUTE ON FUNCTION portal.org_people(uuid, text), portal.journey_contact(uuid) TO portal_app;
