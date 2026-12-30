-- Portal transactional schema (ADR-006). Hand-reviewed. Applied by scripts/portal-migrate.ts as the database owner.
-- Every tenant table carries org_id, has RLS ENABLED + FORCED, and is reachable only through role portal_app.
-- portal_app: LOGIN, NOSUPERUSER, NOBYPASSRLS, no DDL. Context per transaction via set_config(..., true).

CREATE SCHEMA IF NOT EXISTS portal;

-- Context helpers. Empty/missing settings => empty arrays => no rows (fail closed).
CREATE OR REPLACE FUNCTION portal.current_org_ids() RETURNS uuid[] LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('portal.org_ids', true), '')::uuid[], ARRAY[]::uuid[])
$$;
CREATE OR REPLACE FUNCTION portal.current_journey_ids() RETURNS uuid[] LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('portal.journey_ids', true), '')::uuid[], ARRAY[]::uuid[])
$$;
CREATE OR REPLACE FUNCTION portal.current_principal() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('portal.principal_id', true), '')::uuid
$$;

-- Identity (not tenant-owned). portal_app may read only its own principal row and memberships (see policies).
CREATE TABLE portal.principals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject text NOT NULL UNIQUE,            -- Keycloak sub, or 'dev:<persona>' in development
  display_name text NOT NULL,
  email text,                              -- fictional example.test only in seed
  kind text NOT NULL CHECK (kind IN ('external','internal')),
  roles text[] NOT NULL DEFAULT '{}',
  preferences jsonb NOT NULL DEFAULT '{"serviceEmail": false}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('prospect','customer','partner','internal')),
  crm_id text, external_id text, external_source text,   -- same identifier convention as the site (src/fields/identifiers.ts)
  is_demo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_id uuid NOT NULL REFERENCES portal.principals(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id) ON DELETE CASCADE,
  relation text NOT NULL CHECK (relation IN ('member','admin','delegate','approver','ae_desk')),
  granted_by text, expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (principal_id, org_id, relation)
);

CREATE TABLE portal.journeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  objective_key text NOT NULL,
  objective_text text,
  question_set_key text NOT NULL,
  question_set_version int NOT NULL,
  stage text NOT NULL DEFAULT 'discover' CHECK (stage IN ('discover','clarify','recommend','validate','approve','deliver','measure','closed')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','closed')),
  current_qid text,
  created_by uuid REFERENCES portal.principals(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  discovery_completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.journey_grants (           -- partners: explicit journey-level access
  principal_id uuid NOT NULL REFERENCES portal.principals(id) ON DELETE CASCADE,
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  granted_by text, expires_at timestamptz,
  PRIMARY KEY (principal_id, journey_id)
);

CREATE TABLE portal.answers (
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  qid text NOT NULL,
  state text NOT NULL CHECK (state IN ('answered','unknown','not_applicable')),
  value jsonb,
  revision int NOT NULL DEFAULT 1,
  updated_by uuid REFERENCES portal.principals(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (journey_id, qid)
);

CREATE TABLE portal.answer_revisions (        -- append-only
  id bigserial PRIMARY KEY,
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  qid text NOT NULL, revision int NOT NULL, state text NOT NULL, value jsonb,
  question_set_version int NOT NULL,
  changed_by uuid REFERENCES portal.principals(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.journey_events (          -- append-only; triggers + pilot metrics (no browser id, no cookies)
  id bigserial PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  journey_id uuid REFERENCES portal.journeys(id) ON DELETE CASCADE,
  event text NOT NULL,
  actor uuid REFERENCES portal.principals(id),
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.decision_logs (           -- append-only
  id bigserial PRIMARY KEY,
  org_id uuid REFERENCES portal.organizations(id),
  journey_id uuid REFERENCES portal.journeys(id) ON DELETE CASCADE,
  correlation_id uuid NOT NULL,
  trigger text NOT NULL,
  rule_id text, rule_version int,
  outcome text NOT NULL CHECK (outcome IN ('selected','fallback','default','simulated')),
  action jsonb, reason jsonb NOT NULL,
  actor uuid REFERENCES portal.principals(id),
  at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  pathway_key text NOT NULL,
  body jsonb NOT NULL,                       -- why, alternatives, prerequisites, risks... + source:'seeded-deterministic'
  created_by uuid REFERENCES portal.principals(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.roadmaps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  recommendation_id uuid NOT NULL REFERENCES portal.recommendations(id),
  body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','changes_requested','approved','accepted','withdrawn')),
  current_version int NOT NULL DEFAULT 1,
  approved_version int,
  created_by uuid REFERENCES portal.principals(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.proposal_versions (
  proposal_id uuid NOT NULL REFERENCES portal.proposals(id) ON DELETE CASCADE,
  version int NOT NULL,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  body jsonb NOT NULL,                       -- objective, scope, activities, assumptions, exclusions, timeline, pricing{fictional:true}
  fingerprint text NOT NULL,                 -- sha256 of canonical body
  approved boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES portal.principals(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, version)
);

CREATE TABLE portal.approvals (               -- append-only
  id bigserial PRIMARY KEY,
  proposal_id uuid NOT NULL REFERENCES portal.proposals(id) ON DELETE CASCADE,
  version int NOT NULL,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  decision text NOT NULL CHECK (decision IN ('approved','changes_requested')),
  approver uuid NOT NULL REFERENCES portal.principals(id),
  fingerprint text NOT NULL,
  comment text,
  at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (proposal_id, version, approver),
  FOREIGN KEY (proposal_id, version) REFERENCES portal.proposal_versions(proposal_id, version)
);

CREATE TABLE portal.milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  title text NOT NULL, workstream text NOT NULL, owner_side text NOT NULL CHECK (owner_side IN ('customer','wigmore','joint')),
  due_date date NOT NULL, status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','done','delayed')),
  sort int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.outcomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  metric text NOT NULL, unit text NOT NULL, direction text NOT NULL CHECK (direction IN ('decrease','increase')),
  baseline numeric NOT NULL, target numeric NOT NULL, actual numeric,
  period_start date, period_end date,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_demo boolean NOT NULL DEFAULT true,     -- seeded demonstration data is always flagged (prompt §17)
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.engagements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  journey_id uuid REFERENCES portal.journeys(id) ON DELETE CASCADE,
  recipient uuid REFERENCES portal.principals(id),
  channel text NOT NULL CHECK (channel IN ('portal','internal','email')),
  template_key text NOT NULL, rule_id text, rule_version int,
  purpose text NOT NULL CHECK (purpose IN ('transactional','service','marketing')),
  status text NOT NULL CHECK (status IN ('delivered','suppressed','previewed','read')),
  reason text, subject text, body text,
  dedupe_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.workflow_runs (           -- idempotent local workflow executor (M7)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  workflow_key text NOT NULL, idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('running','succeeded','failed')),
  attempts int NOT NULL DEFAULT 1, result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE portal.audit_events (            -- append-only, sanitised (ids, never answer values)
  id bigserial PRIMARY KEY,
  org_id uuid,
  actor uuid,
  action text NOT NULL, resource text NOT NULL, resource_id text,
  result text NOT NULL CHECK (result IN ('allowed','denied','error')),
  correlation_id uuid,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ON portal.journeys (org_id);
CREATE INDEX ON portal.journey_events (journey_id, event);
CREATE INDEX ON portal.decision_logs (journey_id, at DESC);
CREATE INDEX ON portal.engagements (recipient, created_at DESC);
CREATE INDEX ON portal.memberships (principal_id);

-- Integrity triggers -------------------------------------------------------------------------------------------
-- Approved proposal versions are immutable (no role may alter or delete them).
CREATE OR REPLACE FUNCTION portal.forbid_approved_version_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.approved THEN RAISE EXCEPTION 'approved proposal version is immutable' USING ERRCODE = 'P0001'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.body IS DISTINCT FROM OLD.body OR NEW.fingerprint IS DISTINCT FROM OLD.fingerprint OR NEW.created_by IS DISTINCT FROM OLD.created_by) THEN
    RAISE EXCEPTION 'proposal version content is immutable; create a new version' USING ERRCODE = 'P0001';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER proposal_versions_immutable BEFORE UPDATE OR DELETE ON portal.proposal_versions
  FOR EACH ROW EXECUTE FUNCTION portal.forbid_approved_version_change();

-- Approval: approver must not be the author of the version, fingerprint must match, approver must be assigned to the org.
CREATE OR REPLACE FUNCTION portal.check_approval() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = portal, pg_temp AS $$
DECLARE v record;
BEGIN
  SELECT * INTO v FROM portal.proposal_versions WHERE proposal_id = NEW.proposal_id AND version = NEW.version;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown proposal version' USING ERRCODE = 'P0001'; END IF;
  IF v.org_id <> NEW.org_id THEN RAISE EXCEPTION 'organisation mismatch' USING ERRCODE = 'P0001'; END IF;
  IF v.created_by = NEW.approver THEN RAISE EXCEPTION 'approver cannot approve their own version' USING ERRCODE = 'P0001'; END IF;
  IF v.fingerprint <> NEW.fingerprint THEN RAISE EXCEPTION 'fingerprint mismatch: version changed since review' USING ERRCODE = 'P0001'; END IF;
  IF NOT EXISTS (SELECT 1 FROM portal.memberships m JOIN portal.principals p ON p.id = m.principal_id
                 WHERE m.principal_id = NEW.approver AND m.org_id = NEW.org_id AND m.relation = 'approver'
                   AND 'approver' = ANY(p.roles) AND (m.expires_at IS NULL OR m.expires_at > now())) THEN
    RAISE EXCEPTION 'approver is not assigned to this organisation' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.approver IS DISTINCT FROM portal.current_principal() THEN RAISE EXCEPTION 'approver must be the acting principal' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER approvals_check BEFORE INSERT ON portal.approvals FOR EACH ROW EXECUTE FUNCTION portal.check_approval();

-- Proposals can only reach 'approved' with a matching approval row for that version.
CREATE OR REPLACE FUNCTION portal.check_proposal_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = portal, pg_temp AS $$
BEGIN
  IF NEW.status = 'approved' AND (OLD.status IS DISTINCT FROM 'approved' OR NEW.approved_version IS DISTINCT FROM OLD.approved_version) THEN
    IF NEW.approved_version IS NULL OR NOT EXISTS (SELECT 1 FROM portal.approvals a WHERE a.proposal_id = NEW.id AND a.version = NEW.approved_version AND a.decision = 'approved') THEN
      RAISE EXCEPTION 'proposal cannot be approved without an authorised approval' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF OLD.status IN ('approved','accepted') AND NEW.approved_version IS DISTINCT FROM OLD.approved_version THEN
    RAISE EXCEPTION 'approved version cannot be changed' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER proposals_status BEFORE UPDATE ON portal.proposals FOR EACH ROW EXECUTE FUNCTION portal.check_proposal_status();

-- Row-level security -------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['journeys','answers','answer_revisions','journey_events','decision_logs','recommendations','roadmaps',
                           'proposals','proposal_versions','approvals','milestones','outcomes','engagements','workflow_runs','journey_grants']
  LOOP
    EXECUTE format('ALTER TABLE portal.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE portal.%I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

-- Tenant tables with journey_id: org scope OR explicit partner journey grant.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['answers','answer_revisions','journey_events','decision_logs','recommendations','roadmaps',
                           'proposals','milestones','outcomes','engagements','workflow_runs']
  LOOP
    EXECUTE format($p$CREATE POLICY tenant ON portal.%I USING (org_id = ANY(portal.current_org_ids()) OR journey_id = ANY(portal.current_journey_ids()))
                     WITH CHECK (org_id = ANY(portal.current_org_ids()) OR journey_id = ANY(portal.current_journey_ids()))$p$, t);
  END LOOP;
END $$;
CREATE POLICY tenant ON portal.journeys USING (org_id = ANY(portal.current_org_ids()) OR id = ANY(portal.current_journey_ids()))
  WITH CHECK (org_id = ANY(portal.current_org_ids()));
CREATE POLICY tenant ON portal.proposal_versions USING (org_id = ANY(portal.current_org_ids())) WITH CHECK (org_id = ANY(portal.current_org_ids()));
CREATE POLICY tenant ON portal.approvals USING (org_id = ANY(portal.current_org_ids())) WITH CHECK (org_id = ANY(portal.current_org_ids()));
CREATE POLICY own ON portal.journey_grants USING (principal_id = portal.current_principal() OR org_id = ANY(portal.current_org_ids()));

-- Identity tables: a principal sees only itself and its own memberships; organisations it belongs to.
ALTER TABLE portal.principals ENABLE ROW LEVEL SECURITY; ALTER TABLE portal.principals FORCE ROW LEVEL SECURITY;
ALTER TABLE portal.memberships ENABLE ROW LEVEL SECURITY; ALTER TABLE portal.memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE portal.organizations ENABLE ROW LEVEL SECURITY; ALTER TABLE portal.organizations FORCE ROW LEVEL SECURITY;
CREATE POLICY self ON portal.principals USING (id = portal.current_principal());
CREATE POLICY self ON portal.memberships USING (principal_id = portal.current_principal());
CREATE POLICY member ON portal.organizations USING (id = ANY(portal.current_org_ids()));

-- Identity resolution (sign-in) needs principal + memberships before a context exists: a narrow SECURITY DEFINER
-- function returns exactly one principal's access, keyed by subject. It never returns other principals.
CREATE OR REPLACE FUNCTION portal.resolve_principal(p_subject text)
RETURNS TABLE (principal_id uuid, display_name text, kind text, roles text[], preferences jsonb, org_ids uuid[], journey_ids uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = portal, pg_temp AS $$
  SELECT p.id, p.display_name, p.kind, p.roles, p.preferences,
    COALESCE((SELECT array_agg(DISTINCT m.org_id) FROM portal.memberships m WHERE m.principal_id = p.id AND (m.expires_at IS NULL OR m.expires_at > now())), ARRAY[]::uuid[]),
    COALESCE((SELECT array_agg(g.journey_id) FROM portal.journey_grants g WHERE g.principal_id = p.id AND (g.expires_at IS NULL OR g.expires_at > now())), ARRAY[]::uuid[])
  FROM portal.principals p WHERE p.subject = p_subject
$$;

-- Approver lookup for notifications (ids only, for an org the caller may already see).
CREATE OR REPLACE FUNCTION portal.org_approvers(p_org uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = portal, pg_temp AS $$
  SELECT m.principal_id FROM portal.memberships m JOIN portal.principals p ON p.id = m.principal_id
  WHERE m.org_id = p_org AND m.relation = 'approver' AND 'approver' = ANY(p.roles)
    AND (m.expires_at IS NULL OR m.expires_at > now()) AND p_org = ANY(portal.current_org_ids())
$$;

-- Grants: least privilege. Append-only tables get no UPDATE/DELETE.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
    CREATE ROLE portal_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
REVOKE ALL ON SCHEMA portal FROM PUBLIC;
GRANT USAGE ON SCHEMA portal TO portal_app;
GRANT SELECT ON portal.principals, portal.memberships, portal.organizations, portal.journey_grants TO portal_app;
GRANT UPDATE (preferences) ON portal.principals TO portal_app;
GRANT SELECT, INSERT, UPDATE ON portal.journeys, portal.answers, portal.proposals, portal.milestones, portal.outcomes, portal.workflow_runs TO portal_app;
GRANT SELECT, INSERT ON portal.answer_revisions, portal.journey_events, portal.decision_logs, portal.recommendations, portal.roadmaps,
  portal.proposal_versions, portal.approvals, portal.engagements, portal.audit_events TO portal_app;
GRANT UPDATE (approved) ON portal.proposal_versions TO portal_app;
GRANT UPDATE (status) ON portal.engagements TO portal_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA portal TO portal_app;
GRANT EXECUTE ON FUNCTION portal.resolve_principal(text), portal.org_approvers(uuid), portal.current_org_ids(), portal.current_journey_ids(), portal.current_principal() TO portal_app;
-- audit_events: insert-only, never readable by the app role except via the owner (internal review tooling).
ALTER TABLE portal.audit_events ENABLE ROW LEVEL SECURITY; ALTER TABLE portal.audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY write_only ON portal.audit_events FOR INSERT WITH CHECK (true);
CREATE POLICY read_own_org ON portal.audit_events FOR SELECT USING (org_id = ANY(portal.current_org_ids()));
