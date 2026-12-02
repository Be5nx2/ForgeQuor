-- Where a Project keeps its decision records (ADRs), relative to the repository: the Agents that record decisions write
-- there, and may add a record or update the folder's index, never change a record the default branch already has.
ALTER TABLE projects ADD COLUMN decisions_folder TEXT NOT NULL DEFAULT 'docs/adr';
