-- The link to the Review Brief comment last posted on the Run's pull request: the final Gate's evidence points to its
-- "Left for later" section. Null for a Brief posted before, or when the code host gave no link (the pull request's is used).
ALTER TABLE runs ADD COLUMN brief_url TEXT;
