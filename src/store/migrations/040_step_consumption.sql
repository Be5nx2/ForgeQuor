-- What each Step attempt used of its Runner (sc-01): tokens, the Runner's own cost when it states one, and whether the
-- counts are partial (an attempt killed before its total). `consumption_counted` says the attempt's log was read for it,
-- so the attempts recorded before are counted once, at startup, and never scanned again.
ALTER TABLE step_attempts
  ADD COLUMN input_tokens BIGINT,
  ADD COLUMN output_tokens BIGINT,
  ADD COLUMN cache_write_tokens BIGINT,
  ADD COLUMN cache_read_tokens BIGINT,
  ADD COLUMN cost_usd DOUBLE PRECISION,
  ADD COLUMN consumption_partial BOOLEAN,
  ADD COLUMN consumption_counted BOOLEAN NOT NULL DEFAULT false;
