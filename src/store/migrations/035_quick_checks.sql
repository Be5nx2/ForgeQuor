-- Quick Checks (chk-02): commands run on each attempt instead of the Checks, unless the change touches a Wide Path.
ALTER TABLE projects ADD COLUMN quick_checks JSONB NOT NULL DEFAULT '[]';
ALTER TABLE projects ADD COLUMN wide_paths JSONB NOT NULL DEFAULT '[]';
