-- The branch a Run starts from and whose pull request it targets. NULL means the Project's default branch (as it is
-- when the Run starts), so every Run from before this column is unchanged.
ALTER TABLE runs ADD COLUMN base_branch TEXT;
