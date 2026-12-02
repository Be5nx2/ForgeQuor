-- The commit a Review read (the branch head when its round started): a follow-up round is given it, to check the earlier
-- findings and read in full what changed since. Reviews recorded before have none, and their Runs review as before.
ALTER TABLE reviews ADD COLUMN commit_sha TEXT;
