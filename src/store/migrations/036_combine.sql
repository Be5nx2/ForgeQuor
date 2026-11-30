-- A combine Run (cmb-01): the branches it squashes into one, in the order they are applied.
CREATE TABLE combine_branches (
  run_id BIGINT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  branch TEXT NOT NULL,
  PRIMARY KEY (run_id, position)
);

-- The branch name the human asked for at launch; the Run's own branch takes it when its worktree is made. Kept apart from
-- runs.branch so that nothing takes it for a branch the Run already made or pushed.
ALTER TABLE runs ADD COLUMN requested_branch TEXT;
