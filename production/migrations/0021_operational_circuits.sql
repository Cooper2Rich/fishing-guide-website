-- A circuit never alters trusted measurements or releases uncertain reservations.
CREATE TABLE operational_circuits (
 budget_id TEXT PRIMARY KEY NOT NULL REFERENCES usage_budgets(id),
 paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 updated_at INTEGER NOT NULL
) STRICT;
CREATE TRIGGER circuit_admission BEFORE INSERT ON budget_reservations
WHEN NEW.purpose='new-work' AND EXISTS(SELECT 1 FROM operational_circuits WHERE budget_id=NEW.budget_id AND paused=1)
 AND NOT EXISTS(SELECT 1 FROM budget_reservations WHERE budget_id=NEW.budget_id AND operation_key=NEW.operation_key)
BEGIN SELECT RAISE(ABORT,'new work paused for operator review; call Tyson'); END;
-- Rotate noncritical phases; financial inbox consumption always precedes them.
CREATE TABLE scheduled_phase(singleton INTEGER PRIMARY KEY CHECK(singleton=1),phase INTEGER NOT NULL CHECK(phase BETWEEN 0 AND 5)) STRICT;
INSERT INTO scheduled_phase VALUES(1,0);
