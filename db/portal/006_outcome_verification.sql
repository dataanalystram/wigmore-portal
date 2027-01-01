-- M11 item 2: outcome verification. Hand-reviewed; applied by scripts/portal-migrate.ts as the owner. Append-only file.
--
-- States (docs/WORKFLOW.md §7): target_set → result_recorded → evidence_submitted → verification_pending → verified | returned.
-- Any outcome can be revised: a new result version starts again at result_recorded; earlier versions and
-- their verifications stay unchanged (history is kept, never rewritten).
-- Only an authorised reviewer can verify or return: an approver assigned to the organisation (membership 'approver') or a
-- consultant delegated to it (membership 'delegate'), whose delegation is live, and who did not author ANY version of
-- that outcome (no self-verification). The database enforces this; the service checks it first to answer clearly.

ALTER TABLE portal.outcomes ADD COLUMN status text NOT NULL DEFAULT 'target_set'
  CHECK (status IN ('target_set','result_recorded','evidence_submitted','verification_pending','verified','returned'));
ALTER TABLE portal.outcomes ADD COLUMN current_version int NOT NULL DEFAULT 0;
ALTER TABLE portal.outcomes ADD COLUMN verified_version int;

-- Each recorded result is a version; evidence is attached to a version by appending a row of kind 'evidence'.
CREATE TABLE portal.outcome_versions (              -- append-only
  id bigserial PRIMARY KEY,
  outcome_id uuid NOT NULL REFERENCES portal.outcomes(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  version int NOT NULL CHECK (version >= 1),
  kind text NOT NULL CHECK (kind IN ('result','evidence')),
  actual numeric,                                   -- set on 'result' rows only
  source text NOT NULL CHECK (length(btrim(source)) BETWEEN 3 AND 200),   -- where the number or the evidence comes from
  created_by uuid NOT NULL REFERENCES portal.principals(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'result') = (actual IS NOT NULL))
);
CREATE UNIQUE INDEX outcome_versions_result_uq ON portal.outcome_versions (outcome_id, version) WHERE kind = 'result';
CREATE INDEX outcome_versions_outcome_idx ON portal.outcome_versions (outcome_id, version, id);

CREATE TABLE portal.outcome_verifications (         -- append-only
  id bigserial PRIMARY KEY,
  outcome_id uuid NOT NULL REFERENCES portal.outcomes(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES portal.organizations(id),
  journey_id uuid NOT NULL REFERENCES portal.journeys(id) ON DELETE CASCADE,
  version int NOT NULL,
  decision text NOT NULL CHECK (decision IN ('verified','returned')),
  reviewer uuid NOT NULL REFERENCES portal.principals(id),
  reason text CHECK (reason IS NULL OR length(reason) <= 1000),
  at timestamptz NOT NULL DEFAULT now(),
  CHECK (decision <> 'returned' OR length(btrim(coalesce(reason, ''))) >= 5),
  UNIQUE (outcome_id, version, reviewer)
);
CREATE INDEX outcome_verifications_outcome_idx ON portal.outcome_verifications (outcome_id, at DESC);

-- Whether the ACTING principal may verify outcomes of p_org (trigger, and the service for clear answers). Answers only
-- about the caller itself, so it reveals nothing about other people's assignments.
CREATE OR REPLACE FUNCTION portal.is_outcome_reviewer(p_principal uuid, p_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = portal, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM portal.memberships m JOIN portal.principals p ON p.id = m.principal_id
    WHERE m.principal_id = p_principal AND p_principal = portal.current_principal() AND m.org_id = p_org AND (m.expires_at IS NULL OR m.expires_at > now())
      AND ((m.relation = 'approver' AND 'approver' = ANY(p.roles)) OR (m.relation = 'delegate' AND 'consultant' = ANY(p.roles))))
$$;

-- A version row must belong to its outcome's organisation and journey, be written by the acting principal, and a
-- result must be the next version number; evidence must point at the outcome's current result version.
CREATE OR REPLACE FUNCTION portal.check_outcome_version() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = portal, pg_temp AS $$
DECLARE o record;
BEGIN
  SELECT * INTO o FROM portal.outcomes WHERE id = NEW.outcome_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown outcome' USING ERRCODE = 'P0001'; END IF;
  IF o.org_id <> NEW.org_id OR o.journey_id <> NEW.journey_id THEN RAISE EXCEPTION 'organisation or journey mismatch' USING ERRCODE = 'P0001'; END IF;
  IF NEW.created_by IS DISTINCT FROM portal.current_principal() THEN RAISE EXCEPTION 'author must be the acting principal' USING ERRCODE = 'P0001'; END IF;
  IF NEW.kind = 'result' AND NEW.version <> o.current_version + 1 THEN RAISE EXCEPTION 'a result is the next version' USING ERRCODE = 'P0001'; END IF;
  IF NEW.kind = 'evidence' AND (NEW.version <> o.current_version OR o.current_version = 0) THEN RAISE EXCEPTION 'evidence belongs to the current result' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER outcome_versions_check BEFORE INSERT ON portal.outcome_versions FOR EACH ROW EXECUTE FUNCTION portal.check_outcome_version();

-- Verification: the acting principal is an authorised reviewer, authored no version of this outcome, and reviews the
-- current version while it is pending verification.
CREATE OR REPLACE FUNCTION portal.check_outcome_verification() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = portal, pg_temp AS $$
DECLARE o record;
BEGIN
  SELECT * INTO o FROM portal.outcomes WHERE id = NEW.outcome_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown outcome' USING ERRCODE = 'P0001'; END IF;
  IF o.org_id <> NEW.org_id OR o.journey_id <> NEW.journey_id THEN RAISE EXCEPTION 'organisation or journey mismatch' USING ERRCODE = 'P0001'; END IF;
  IF NEW.reviewer IS DISTINCT FROM portal.current_principal() THEN RAISE EXCEPTION 'reviewer must be the acting principal' USING ERRCODE = 'P0001'; END IF;
  IF NOT portal.is_outcome_reviewer(NEW.reviewer, NEW.org_id) THEN RAISE EXCEPTION 'not an authorised outcome reviewer for this organisation' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM portal.outcome_versions v WHERE v.outcome_id = NEW.outcome_id AND v.created_by = NEW.reviewer) THEN
    RAISE EXCEPTION 'a reviewer cannot verify an outcome they recorded or evidenced' USING ERRCODE = 'P0001';
  END IF;
  IF o.status <> 'verification_pending' OR NEW.version <> o.current_version THEN RAISE EXCEPTION 'only the current version, pending verification, can be reviewed' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER outcome_verifications_check BEFORE INSERT ON portal.outcome_verifications FOR EACH ROW EXECUTE FUNCTION portal.check_outcome_verification();

-- Outcome status moves only along the state machine, and every move is backed by the row that justifies it.
CREATE OR REPLACE FUNCTION portal.check_outcome_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = portal, pg_temp AS $$
BEGIN
  IF NEW.current_version < OLD.current_version THEN RAISE EXCEPTION 'outcome versions only move forward' USING ERRCODE = 'P0001'; END IF;
  IF NEW.verified_version IS DISTINCT FROM OLD.verified_version AND NEW.status <> 'verified' THEN RAISE EXCEPTION 'verified version changes only on verification' USING ERRCODE = 'P0001'; END IF;
  -- The self-reported actual always mirrors the current result version (it cannot be edited on its own).
  IF NEW.actual IS DISTINCT FROM OLD.actual AND NOT EXISTS (SELECT 1 FROM portal.outcome_versions v WHERE v.outcome_id = NEW.id AND v.version = NEW.current_version AND v.kind = 'result' AND v.actual = NEW.actual) THEN
    RAISE EXCEPTION 'the measured value changes only with a new result version' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = OLD.status AND NEW.current_version = OLD.current_version THEN RETURN NEW; END IF;
  IF NEW.status = 'result_recorded' THEN
    -- A new result may be recorded from any state (a revision); it supersedes a pending review, which stays in the history.
    IF NEW.current_version <> OLD.current_version + 1
       OR NOT EXISTS (SELECT 1 FROM portal.outcome_versions v WHERE v.outcome_id = NEW.id AND v.version = NEW.current_version AND v.kind = 'result') THEN
      RAISE EXCEPTION 'a result needs its version row' USING ERRCODE = 'P0001'; END IF;
  ELSIF NEW.status = 'evidence_submitted' THEN
    IF OLD.status NOT IN ('result_recorded','evidence_submitted') OR NEW.current_version <> OLD.current_version
       OR NOT EXISTS (SELECT 1 FROM portal.outcome_versions v WHERE v.outcome_id = NEW.id AND v.version = NEW.current_version AND v.kind = 'evidence') THEN
      RAISE EXCEPTION 'evidence needs its row on the current version' USING ERRCODE = 'P0001'; END IF;
  ELSIF NEW.status = 'verification_pending' THEN
    IF OLD.status <> 'evidence_submitted' OR NEW.current_version <> OLD.current_version THEN RAISE EXCEPTION 'verification is requested after evidence is submitted' USING ERRCODE = 'P0001'; END IF;
  ELSIF NEW.status IN ('verified','returned') THEN
    IF OLD.status <> 'verification_pending' OR NEW.current_version <> OLD.current_version
       OR NOT EXISTS (SELECT 1 FROM portal.outcome_verifications r WHERE r.outcome_id = NEW.id AND r.version = NEW.current_version AND r.decision = NEW.status) THEN
      RAISE EXCEPTION 'a review outcome needs an authorised review record' USING ERRCODE = 'P0001'; END IF;
    IF NEW.status = 'verified' AND NEW.verified_version IS DISTINCT FROM NEW.current_version THEN RAISE EXCEPTION 'verified version must be the reviewed version' USING ERRCODE = 'P0001'; END IF;
  ELSE
    RAISE EXCEPTION 'outcome status % cannot be set here', NEW.status USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER outcomes_status BEFORE UPDATE ON portal.outcomes FOR EACH ROW EXECUTE FUNCTION portal.check_outcome_status();

-- RLS: forced, tenant scope (organisation or partner journey grant), as every other tenant table.
ALTER TABLE portal.outcome_versions ENABLE ROW LEVEL SECURITY; ALTER TABLE portal.outcome_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE portal.outcome_verifications ENABLE ROW LEVEL SECURITY; ALTER TABLE portal.outcome_verifications FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON portal.outcome_versions USING (org_id = ANY(portal.current_org_ids()) OR journey_id = ANY(portal.current_journey_ids()))
  WITH CHECK (org_id = ANY(portal.current_org_ids()));
CREATE POLICY tenant ON portal.outcome_verifications USING (org_id = ANY(portal.current_org_ids()) OR journey_id = ANY(portal.current_journey_ids()))
  WITH CHECK (org_id = ANY(portal.current_org_ids()));

-- Insert-only grants: history can be added to, never changed or removed by the application role.
GRANT SELECT, INSERT ON portal.outcome_versions, portal.outcome_verifications TO portal_app;
GRANT USAGE ON SEQUENCE portal.outcome_versions_id_seq, portal.outcome_verifications_id_seq TO portal_app;
GRANT EXECUTE ON FUNCTION portal.is_outcome_reviewer(uuid, uuid) TO portal_app;
