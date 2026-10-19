-- Intake policy is immutable evidence, independent of reservation/payment state.
ALTER TABLE change_requests ADD COLUMN receipt_source TEXT CHECK(receipt_source IN ('customer','staff-phone','guide'));
ALTER TABLE change_requests ADD COLUMN recorded_at INTEGER CHECK(recorded_at BETWEEN received_at AND 253402300799999);
ALTER TABLE change_requests ADD COLUMN recorded_by TEXT REFERENCES administrators(id);
ALTER TABLE change_requests ADD COLUMN actor_binding TEXT;
ALTER TABLE change_requests ADD COLUMN request_fingerprint TEXT;
ALTER TABLE change_requests ADD COLUMN mutation_nonce TEXT;
ALTER TABLE change_requests ADD COLUMN scheduled_start_at INTEGER;
ALTER TABLE change_requests ADD COLUMN guide_request_id TEXT REFERENCES change_requests(id);
ALTER TABLE change_requests ADD COLUMN customer_choice TEXT CHECK(customer_choice IN ('undecided','refund','transfer'));
ALTER TABLE change_requests ADD COLUMN personal_adjustment TEXT CHECK(length(personal_adjustment) <= 2000);
CREATE INDEX changes_guide_approval ON change_requests(inquiry_id, original_approval_id, received_at, id)
 WHERE kind='guide-cancel' AND eligibility_decision='guide-choice' AND state NOT IN ('declined','withdrawn');
-- Decisions, replacement approvals and reviewed adjustment instructions remain
-- mutable. The intake evidence itself never changes, including on exact replay.
CREATE TRIGGER changes_immutable_intake BEFORE UPDATE ON change_requests
WHEN NEW.id IS NOT OLD.id OR NEW.inquiry_id IS NOT OLD.inquiry_id
 OR NEW.original_approval_id IS NOT OLD.original_approval_id OR NEW.kind IS NOT OLD.kind
 OR NEW.reason IS NOT OLD.reason OR NEW.proposed_details_json IS NOT OLD.proposed_details_json
 OR NEW.eligibility_decision IS NOT OLD.eligibility_decision OR NEW.operation_key IS NOT OLD.operation_key
 OR NEW.received_at IS NOT OLD.received_at OR NEW.receipt_source IS NOT OLD.receipt_source
 OR NEW.recorded_at IS NOT OLD.recorded_at OR NEW.recorded_by IS NOT OLD.recorded_by
 OR NEW.actor_binding IS NOT OLD.actor_binding OR NEW.request_fingerprint IS NOT OLD.request_fingerprint
 OR NEW.mutation_nonce IS NOT OLD.mutation_nonce OR NEW.scheduled_start_at IS NOT OLD.scheduled_start_at
 OR NEW.guide_request_id IS NOT OLD.guide_request_id OR NEW.customer_choice IS NOT OLD.customer_choice
BEGIN SELECT RAISE(ABORT, 'change intake receipt is immutable'); END;
