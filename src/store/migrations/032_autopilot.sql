-- Autopilot: an Orchestrator answers a Run's Gates. The Run keeps its Autopilot settings frozen (NULL: not on Autopilot)
-- and the session the Orchestrator keeps for the whole Run. A Gate records who decided it and why (older decisions read
-- as human), and, when the Orchestrator gave it back, why and what it recommended.
ALTER TABLE runs ADD COLUMN autopilot JSONB;
ALTER TABLE runs ADD COLUMN orchestrator_session TEXT;
ALTER TABLE gates ADD COLUMN decided_by TEXT NOT NULL DEFAULT 'human';
ALTER TABLE gates ADD COLUMN reasoning TEXT;
ALTER TABLE gates ADD COLUMN handed_back_reason TEXT;
ALTER TABLE gates ADD COLUMN handed_back_recommendation TEXT;
