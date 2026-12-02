-- A Step's loop counts the times it sent the work back since the human last gave it a fresh budget, not the passes it
-- finished: a Check that passed while a Review sent the Developer back no longer uses up the Checks' `max_attempts`.
-- `budget_from` stays for the Runs recorded with it, and is no longer read. Rows in flight start from no send back.
ALTER TABLE step_states ADD COLUMN rejections INTEGER NOT NULL DEFAULT 0;
