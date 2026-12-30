-- Display names of people who share the caller's scope (collaborators, approvers, consultants). Names only; never email.
-- Runs with the view owner's rights (bypasses principals RLS) but filters by the caller's transaction-local scope.
CREATE VIEW portal.people_in_scope WITH (security_barrier = true) AS
  SELECT p.id, p.display_name, p.kind FROM portal.principals p
  WHERE p.id = portal.current_principal()
     OR EXISTS (SELECT 1 FROM portal.memberships m WHERE m.principal_id = p.id AND m.org_id = ANY(portal.current_org_ids()))
     OR EXISTS (SELECT 1 FROM portal.journey_grants g WHERE g.principal_id = p.id AND g.journey_id = ANY(portal.current_journey_ids()));
GRANT SELECT ON portal.people_in_scope TO portal_app;
