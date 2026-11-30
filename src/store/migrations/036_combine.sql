-- A combine Run (cmb-01): the branches it squashes into one, in the order they are applied.
CREATE TABLE combine_branches (
  run_id BIGINT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  branch TEXT NOT NULL,
  PRIMARY KEY (run_id, position)
);
