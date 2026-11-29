-- Easy and Hard modes each get their own board. Scores from before Hard mode existed are Easy.
ALTER TABLE scores ADD COLUMN difficulty TEXT NOT NULL DEFAULT 'easy' CHECK (difficulty IN ('easy', 'hard'));
DROP INDEX IF EXISTS scores_by_score;
CREATE INDEX IF NOT EXISTS scores_by_difficulty ON scores (difficulty, score DESC, id ASC);
