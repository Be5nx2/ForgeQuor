-- osg-01: the Orchestrator starts a fresh session at each Gate, told its earlier decisions in the briefing, so a Run no
-- longer keeps one. A Run on Autopilot at upgrade time asks fresh at its next Gate.
ALTER TABLE runs DROP COLUMN IF EXISTS orchestrator_session;
