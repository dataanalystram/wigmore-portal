-- M10: in-app channel, help requests and evidence queries. Hand-reviewed; applied by scripts/portal-migrate.ts as owner.
-- 1) Engagements may be delivered in-app (a component on the page) as well as portal inbox, internal notice and email preview.
ALTER TABLE portal.engagements DROP CONSTRAINT engagements_channel_check;
ALTER TABLE portal.engagements ADD CONSTRAINT engagements_channel_check CHECK (channel IN ('portal','in_app','internal','email'));

-- 2) Engagement interactions (impression, click, dismissal, completion) and consented behavioural events reuse
--    portal.journey_events (append-only, RLS by organisation or granted journey). Evidence and exposure lookups by
--    event and time, and decision lookups by rule, need indexes. No new table, no browser identifier.
CREATE INDEX IF NOT EXISTS journey_events_event_at_idx ON portal.journey_events (event, at DESC);
CREATE INDEX IF NOT EXISTS journey_events_actor_at_idx ON portal.journey_events (actor, at DESC);
CREATE INDEX IF NOT EXISTS decision_logs_rule_at_idx ON portal.decision_logs (rule_id, at DESC);
CREATE INDEX IF NOT EXISTS decision_logs_correlation_idx ON portal.decision_logs (correlation_id);
CREATE INDEX IF NOT EXISTS engagements_journey_idx ON portal.engagements (journey_id, created_at DESC);

-- 3) Help-request routing (board 15 "escalate to an assigned consultant only if help is needed"; gap G16): the
--    delegated consultants of an organisation the caller can already see. Same shape and guard as org_people().
--    Gainsight AEs have no assignment to customer organisations yet (G15, Requires Mark), so there is no AE lookup.
CREATE OR REPLACE FUNCTION portal.org_consultants(p_org uuid) RETURNS TABLE (principal_id uuid, display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = portal, pg_temp AS $$
  SELECT p.id, p.display_name FROM portal.memberships m JOIN portal.principals p ON p.id = m.principal_id
  WHERE m.org_id = p_org AND m.relation = 'delegate' AND 'consultant' = ANY(p.roles)
    AND (m.expires_at IS NULL OR m.expires_at > now()) AND p_org = ANY(portal.current_org_ids())
$$;
GRANT EXECUTE ON FUNCTION portal.org_consultants(uuid) TO portal_app;
