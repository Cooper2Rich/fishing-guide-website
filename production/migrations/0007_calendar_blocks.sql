-- Metadata belongs to the allocation; its version is the edit CAS boundary.
ALTER TABLE calendar_allocations ADD COLUMN block_purpose TEXT CHECK(block_purpose IN ('travel','preparation','time-off','buffer'));
ALTER TABLE calendar_allocations ADD COLUMN label TEXT NOT NULL DEFAULT '' CHECK(length(label) <= 100);
ALTER TABLE calendar_allocations ADD COLUMN notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 2000);
CREATE INDEX allocation_calendar_range ON calendar_allocations(resource, start_at, id, end_at);
