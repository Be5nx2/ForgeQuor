-- Take over: the human ended Autopilot for the rest of a Run. `autopilot` goes back to NULL (the Run is the human's
-- again, one way) and this says when, so the Run still tells it was once delegated.
ALTER TABLE runs ADD COLUMN taken_over_at TIMESTAMPTZ;
