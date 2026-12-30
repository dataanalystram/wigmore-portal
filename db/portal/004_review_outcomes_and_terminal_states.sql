-- Commercial review gets its third outcome, "declined" (docs/WORKFLOW.md §4), and the database itself enforces
-- that review outcomes are backed by an approval row and that terminal proposals never change again.
-- Append-only: 001_init.sql is not edited (checksummed by scripts/portal-migrate.ts).

ALTER TABLE portal.proposals DROP CONSTRAINT proposals_status_check;
ALTER TABLE portal.proposals ADD CONSTRAINT proposals_status_check
  CHECK (status IN ('draft','in_review','changes_requested','approved','accepted','withdrawn','rejected'));

ALTER TABLE portal.approvals DROP CONSTRAINT approvals_decision_check;
ALTER TABLE portal.approvals ADD CONSTRAINT approvals_decision_check
  CHECK (decision IN ('approved','changes_requested','rejected'));

-- Same function as 001 plus: (1) 'changes_requested' and 'rejected' need a matching review row for the current
-- version, like 'approved' always did; (2) accepted, rejected and withdrawn are terminal.
CREATE OR REPLACE FUNCTION portal.check_proposal_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = portal, pg_temp AS $$
BEGIN
  IF OLD.status IN ('accepted','rejected','withdrawn') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'proposal is %: it cannot change any more', OLD.status USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'approved' AND (OLD.status IS DISTINCT FROM 'approved' OR NEW.approved_version IS DISTINCT FROM OLD.approved_version) THEN
    IF NEW.approved_version IS NULL OR NOT EXISTS (SELECT 1 FROM portal.approvals a WHERE a.proposal_id = NEW.id AND a.version = NEW.approved_version AND a.decision = 'approved') THEN
      RAISE EXCEPTION 'proposal cannot be approved without an authorised approval' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW.status IN ('changes_requested','rejected') AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF NOT EXISTS (SELECT 1 FROM portal.approvals a WHERE a.proposal_id = NEW.id AND a.version = NEW.current_version AND a.decision = NEW.status) THEN
      RAISE EXCEPTION 'a review outcome needs an authorised review record' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF OLD.status IN ('approved','accepted') AND NEW.approved_version IS DISTINCT FROM OLD.approved_version THEN
    RAISE EXCEPTION 'approved version cannot be changed' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
