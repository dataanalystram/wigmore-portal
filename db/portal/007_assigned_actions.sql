-- M11 item 4: assigned actions (human workflows). Hand-reviewed; applied by scripts/portal-migrate.ts as the owner.
-- One row per routed piece of human work: discovery review, commercial review, consultant help request, outcome verification.
-- Routing is DEMONSTRATION routing (docs/DECISION-REGISTER.md DR-M11-4): who gets an action and its due date are a stand-in
-- until an assignment and SLA model is agreed. Commercial review and outcome verification take their status from their
-- subject (approvals, outcome verifications), so those rows never change; help requests and discovery reviews are moved by
-- their assignee only, and every move is an append-only history row.

CREATE TABLE portal.assigned_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('discovery_review','commercial_review','help_request','outcome_verification')),
  subject_id text NOT NULL,                  -- journey, proposal or outcome id the action is about
  subject_version int,                       -- proposal or outcome version under review (derived kinds)
  assignee uuid NOT NULL REFERENCES portal.principals(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','responded','correction_requested','completed','cancelled')),
  due_date date NOT NULL,
  routing text NOT NULL DEFAULT 'demonstration' CHECK (routing = 'demonstration'),
  dedupe_key text NOT NULL UNIQUE,
  created_by uuid REFERENCES portal.principals(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assigned_actions_assignee_idx ON portal.assigned_actions (assignee, status, due_date);
CREATE INDEX assigned_actions_journey_idx ON portal.assigned_actions (journey_id);

CREATE TABLE portal.assigned_action_history (   -- append-only
  id bigserial PRIMARY KEY,
  action_id uuid NOT NULL REFERENCES portal.assigned_actions(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  from_status text, to_status text NOT NULL,
  note text CHECK (note IS NULL OR length(note) <= 1000),
  actor uuid NOT NULL REFERENCES portal.principals(id),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assigned_action_history_action_idx ON portal.assigned_action_history (action_id, at);

-- Only the assignee moves an action, only manual kinds move at all, completed/cancelled are terminal, and every move has
-- its history row written by the same person in the same transaction (checked by the history trigger below).
CREATE OR REPLACE FUNCTION portal.check_assigned_action() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = portal, pg_temp AS $$
BEGIN
  IF NEW.org_id <> OLD.org_id OR NEW.journey_id <> OLD.journey_id OR NEW.kind <> OLD.kind OR NEW.assignee <> OLD.assignee OR NEW.subject_id <> OLD.subject_id
     OR NEW.subject_version IS DISTINCT FROM OLD.subject_version OR NEW.due_date <> OLD.due_date OR NEW.dedupe_key <> OLD.dedupe_key THEN
    RAISE EXCEPTION 'only the status of an assigned action changes' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.kind IN ('commercial_review','outcome_verification') THEN RAISE EXCEPTION 'this action follows its subject; it is not moved by hand' USING ERRCODE = 'P0001'; END IF;
  IF OLD.assignee IS DISTINCT FROM portal.current_principal() THEN RAISE EXCEPTION 'only the assignee can act on this' USING ERRCODE = 'P0001'; END IF;
  IF OLD.status IN ('completed','cancelled') AND NEW.status IS DISTINCT FROM OLD.status THEN RAISE EXCEPTION 'action is closed' USING ERRCODE = 'P0001'; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT EXISTS (SELECT 1 FROM portal.assigned_action_history h WHERE h.action_id = NEW.id AND h.to_status = NEW.status AND h.from_status = OLD.status AND h.actor = portal.current_principal() AND h.at = now()) THEN
    RAISE EXCEPTION 'a status change needs its history row' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER assigned_actions_check BEFORE UPDATE ON portal.assigned_actions FOR EACH ROW EXECUTE FUNCTION portal.check_assigned_action();

CREATE OR REPLACE FUNCTION portal.check_assigned_action_history() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = portal, pg_temp AS $$
DECLARE x record;
BEGIN
  SELECT * INTO x FROM portal.assigned_actions WHERE id = NEW.action_id;
  IF NOT FOUND OR x.org_id <> NEW.org_id OR x.journey_id <> NEW.journey_id THEN RAISE EXCEPTION 'history must match its action' USING ERRCODE = 'P0001'; END IF;
  IF NEW.actor IS DISTINCT FROM portal.current_principal() THEN RAISE EXCEPTION 'history is written by the acting principal' USING ERRCODE = 'P0001'; END IF;
  IF NEW.from_status IS NOT NULL AND x.assignee IS DISTINCT FROM NEW.actor THEN RAISE EXCEPTION 'only the assignee records a move' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER assigned_action_history_check BEFORE INSERT ON portal.assigned_action_history FOR EACH ROW EXECUTE FUNCTION portal.check_assigned_action_history();

ALTER TABLE portal.assigned_actions ENABLE ROW LEVEL SECURITY; ALTER TABLE portal.assigned_actions FORCE ROW LEVEL SECURITY;
ALTER TABLE portal.assigned_action_history ENABLE ROW LEVEL SECURITY; ALTER TABLE portal.assigned_action_history FORCE ROW LEVEL SECURITY;
-- Visible within the organisation scope (customers see the actions on their journeys; partners hold no organisation scope).
CREATE POLICY tenant_read ON portal.assigned_actions FOR SELECT USING (org_id = ANY(portal.current_org_ids()));
CREATE POLICY tenant_insert ON portal.assigned_actions FOR INSERT WITH CHECK (org_id = ANY(portal.current_org_ids()));
CREATE POLICY assignee_update ON portal.assigned_actions FOR UPDATE USING (assignee = portal.current_principal() AND org_id = ANY(portal.current_org_ids()))
  WITH CHECK (assignee = portal.current_principal() AND org_id = ANY(portal.current_org_ids()));
CREATE POLICY tenant_read ON portal.assigned_action_history FOR SELECT USING (org_id = ANY(portal.current_org_ids()));
CREATE POLICY tenant_insert ON portal.assigned_action_history FOR INSERT WITH CHECK (org_id = ANY(portal.current_org_ids()) AND actor = portal.current_principal());

GRANT SELECT, INSERT ON portal.assigned_actions, portal.assigned_action_history TO portal_app;
GRANT UPDATE (status, updated_at) ON portal.assigned_actions TO portal_app;
GRANT USAGE ON SEQUENCE portal.assigned_action_history_id_seq TO portal_app;
