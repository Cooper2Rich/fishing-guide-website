CREATE INDEX inquiries_workspace_customers ON inquiries (
  archived, (business_state = 'requested' AND trim(follow_up) = '') DESC, created_at DESC, id DESC
);
CREATE INDEX backup_manifests_latest ON backup_manifests(created_at DESC);
CREATE INDEX checkout_lifecycles_review ON checkout_lifecycles(inquiry_id) WHERE exception_code IS NOT NULL;
CREATE INDEX provider_events_review ON provider_events(state) WHERE state = 'failed';

-- A derived count keeps every workspace page load independent of total inquiry volume.
CREATE TABLE workspace_follow_up (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  total INTEGER NOT NULL CHECK (total >= 0)
);
INSERT INTO workspace_follow_up
SELECT 1, count(*) FROM inquiries WHERE archived = 0 AND business_state = 'requested' AND trim(follow_up) = '';

CREATE TRIGGER workspace_follow_up_insert AFTER INSERT ON inquiries
WHEN NEW.archived = 0 AND NEW.business_state = 'requested' AND trim(NEW.follow_up) = ''
BEGIN
  UPDATE workspace_follow_up SET total = total + 1 WHERE singleton = 1;
END;

CREATE TRIGGER workspace_follow_up_update AFTER UPDATE OF archived, business_state, follow_up ON inquiries
WHEN (NEW.archived = 0 AND NEW.business_state = 'requested' AND trim(NEW.follow_up) = '') <>
     (OLD.archived = 0 AND OLD.business_state = 'requested' AND trim(OLD.follow_up) = '')
BEGIN
  UPDATE workspace_follow_up SET total = total
    + (NEW.archived = 0 AND NEW.business_state = 'requested' AND trim(NEW.follow_up) = '')
    - (OLD.archived = 0 AND OLD.business_state = 'requested' AND trim(OLD.follow_up) = '')
    WHERE singleton = 1;
END;

CREATE TRIGGER workspace_follow_up_delete AFTER DELETE ON inquiries
WHEN OLD.archived = 0 AND OLD.business_state = 'requested' AND trim(OLD.follow_up) = ''
BEGIN
  UPDATE workspace_follow_up SET total = total - 1 WHERE singleton = 1;
END;
