-- Each saved text gets a new random revision. Publishing names the one that Noah confirmed.
-- A row from before this change has none, so it needs a new preview before Brain can publish it.
ALTER TABLE posts ADD COLUMN revision TEXT;
