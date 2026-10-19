-- UTC timestamps are integer milliseconds since Unix epoch (never local wall time).
-- STRICT plus explicit ranges reject fractional cents/times, invalid enums and broken links.
CREATE TABLE administrators (
  id TEXT PRIMARY KEY NOT NULL,
  google_subject TEXT NOT NULL UNIQUE CHECK(length(google_subject) BETWEEN 1 AND 255),
  role TEXT NOT NULL CHECK(role IN ('tyson','cooper')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0)
) STRICT;
CREATE UNIQUE INDEX one_enabled_admin_per_role ON administrators(role) WHERE enabled = 1;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL CHECK(length(token_hash) = 64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  administrator_id TEXT NOT NULL REFERENCES administrators(id),
  csrf_hash TEXT NOT NULL CHECK(length(csrf_hash) = 64 AND csrf_hash NOT GLOB '*[^0-9a-f]*'),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  authenticated_at INTEGER NOT NULL CHECK(authenticated_at BETWEEN 0 AND 253402300799999),
  last_seen_at INTEGER NOT NULL CHECK(last_seen_at BETWEEN created_at AND 253402300799999),
  expires_at INTEGER NOT NULL CHECK(expires_at > created_at AND expires_at <= created_at + 28800000),
  revoked_at INTEGER CHECK(revoked_at BETWEEN created_at AND 253402300799999)
) STRICT;
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE INDEX sessions_administrator ON sessions(administrator_id, expires_at);

CREATE TABLE inquiries (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 100),
  reference TEXT NOT NULL UNIQUE CHECK(length(reference) BETWEEN 1 AND 100),
  intent_key TEXT NOT NULL UNIQUE CHECK(length(intent_key) BETWEEN 1 AND 128),
  kind TEXT NOT NULL CHECK(kind IN ('fishing','electronics','recommendation')),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
  email TEXT NOT NULL CHECK(length(email) BETWEEN 1 AND 254),
  phone TEXT CHECK(length(phone) BETWEEN 1 AND 40),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 2000),
  details_json TEXT NOT NULL CHECK(json_valid(details_json) AND json_type(details_json) = 'object'),
  source_recommendation_id TEXT REFERENCES inquiries(id) ON DELETE SET NULL,
  business_state TEXT NOT NULL DEFAULT 'requested' CHECK(business_state IN
    ('requested','preparing-approval','awaiting-deposit','confirmed','expired-unpaid','cancelled','completed','no-show')),
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  follow_up TEXT NOT NULL DEFAULT '' CHECK(length(follow_up) <= 2000),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  received_at INTEGER NOT NULL CHECK(received_at BETWEEN 0 AND 253402300799999),
  updated_at INTEGER NOT NULL CHECK(updated_at BETWEEN created_at AND 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  CHECK(kind = 'recommendation' OR phone IS NOT NULL),
  CHECK(kind <> 'recommendation' OR business_state = 'requested'),
  CHECK(source_recommendation_id IS NULL OR (kind <> 'recommendation' AND source_recommendation_id <> id))
) STRICT;
CREATE INDEX inquiries_inbox ON inquiries(archived, created_at DESC, id DESC);
CREATE INDEX inquiries_state ON inquiries(business_state, created_at DESC, id DESC);
CREATE INDEX inquiries_email ON inquiries(email, created_at DESC, id DESC);
CREATE INDEX inquiries_source ON inquiries(source_recommendation_id);
CREATE TRIGGER inquiry_recommendation_link BEFORE INSERT ON inquiries
WHEN NEW.source_recommendation_id IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM inquiries WHERE id = NEW.source_recommendation_id AND kind = 'recommendation')
BEGIN SELECT RAISE(ABORT, 'source must be a recommendation'); END;
CREATE TRIGGER inquiry_identity_immutable BEFORE UPDATE OF kind, intent_key, reference ON inquiries
BEGIN SELECT RAISE(ABORT, 'inquiry origin is immutable'); END;
-- A reviewed deletion may unlink its deleted recommendation via the FK action.
CREATE TRIGGER inquiry_source_immutable BEFORE UPDATE OF source_recommendation_id ON inquiries
WHEN NOT (NEW.source_recommendation_id IS NULL AND OLD.source_recommendation_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM inquiries WHERE id = OLD.source_recommendation_id))
BEGIN SELECT RAISE(ABORT, 'inquiry origin is immutable'); END;

CREATE TABLE price_versions (
  id TEXT PRIMARY KEY NOT NULL,
  currency TEXT NOT NULL CHECK(currency = 'USD'),
  rates_json TEXT NOT NULL CHECK(json_valid(rates_json) AND json_type(rates_json) = 'object')
    CHECK(json_type(rates_json, '$.base.bassHalf') IS 'integer' AND json_extract(rates_json, '$.base.bassHalf') BETWEEN 7500 AND 9007199254740991)
    CHECK(json_type(rates_json, '$.base.bassFull') IS 'integer' AND json_extract(rates_json, '$.base.bassFull') BETWEEN 7500 AND 9007199254740991)
    CHECK(json_type(rates_json, '$.base.crappieHalf') IS 'integer' AND json_extract(rates_json, '$.base.crappieHalf') BETWEEN 7500 AND 9007199254740991)
    CHECK(json_type(rates_json, '$.base.crappieFull') IS 'integer' AND json_extract(rates_json, '$.base.crappieFull') BETWEEN 7500 AND 9007199254740991)
    CHECK(json_type(rates_json, '$.base.hybridsHalf') IS 'integer' AND json_extract(rates_json, '$.base.hybridsHalf') BETWEEN 7500 AND 9007199254740991)
    CHECK(json_type(rates_json, '$.base.electronics') IS 'integer' AND json_extract(rates_json, '$.base.electronics') BETWEEN 7500 AND 9007199254740991)
    CHECK(json_type(rates_json, '$.extraOne') IS 'integer' AND json_extract(rates_json, '$.extraOne') BETWEEN 0 AND 9007199254740991)
    CHECK(json_type(rates_json, '$.extraTwo') IS 'integer' AND json_extract(rates_json, '$.extraTwo') BETWEEN 0 AND 9007199254740991),
  created_by TEXT REFERENCES administrators(id),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999)
) STRICT;
CREATE TRIGGER price_versions_immutable BEFORE UPDATE ON price_versions
BEGIN SELECT RAISE(ABORT, 'price versions are immutable'); END;
CREATE TRIGGER price_versions_retained BEFORE DELETE ON price_versions
BEGIN SELECT RAISE(ABORT, 'price versions are retained'); END;

CREATE TABLE quotes (
  id TEXT PRIMARY KEY NOT NULL,
  inquiry_id TEXT NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK(stage IN ('request','approval')),
  revision INTEGER NOT NULL CHECK(revision > 0),
  price_version_id TEXT NOT NULL REFERENCES price_versions(id),
  original_quote_id TEXT REFERENCES quotes(id),
  snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json) AND json_type(snapshot_json) = 'object'),
  currency TEXT NOT NULL CHECK(currency = 'USD'),
  base_cents INTEGER NOT NULL CHECK(base_cents BETWEEN 0 AND 9007199254740991),
  surcharge_cents INTEGER NOT NULL CHECK(surcharge_cents BETWEEN 0 AND 9007199254740991),
  total_cents INTEGER NOT NULL CHECK(total_cents BETWEEN 7500 AND 9007199254740991),
  deposit_cents INTEGER NOT NULL CHECK(deposit_cents = 7500),
  balance_cents INTEGER NOT NULL CHECK(balance_cents BETWEEN 0 AND 9007199254740991),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  UNIQUE(inquiry_id, stage, revision), UNIQUE(id, inquiry_id),
  CHECK(total_cents = base_cents + surcharge_cents AND balance_cents = total_cents - deposit_cents),
  CHECK(json_extract(snapshot_json, '$.stage') IS stage
    AND json_extract(snapshot_json, '$.revision') IS revision
    AND json_extract(snapshot_json, '$.breakdown.priceVersion.id') IS price_version_id
    AND json_extract(snapshot_json, '$.breakdown.currency') IS currency
    AND json_extract(snapshot_json, '$.breakdown.baseCents') IS base_cents
    AND json_extract(snapshot_json, '$.breakdown.surchargeCents') IS surcharge_cents
    AND json_extract(snapshot_json, '$.breakdown.totalCents') IS total_cents
    AND json_extract(snapshot_json, '$.breakdown.depositCents') IS deposit_cents
    AND json_extract(snapshot_json, '$.breakdown.balanceCents') IS balance_cents),
  CHECK((stage = 'request' AND original_quote_id IS NULL) OR (stage = 'approval' AND original_quote_id IS NOT NULL))
) STRICT;
CREATE INDEX quotes_inquiry ON quotes(inquiry_id, created_at DESC, id DESC);
CREATE TRIGGER quotes_immutable BEFORE UPDATE ON quotes
BEGIN SELECT RAISE(ABORT, 'quotes are immutable'); END;
CREATE TRIGGER quote_history_retained BEFORE DELETE ON quotes
WHEN EXISTS (SELECT 1 FROM inquiries WHERE id = OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT, 'quote history is retained until reviewed inquiry deletion'); END;
CREATE TRIGGER quote_original_scope BEFORE INSERT ON quotes WHEN NEW.stage = 'approval' AND NOT EXISTS
  (SELECT 1 FROM quotes WHERE id = NEW.original_quote_id AND inquiry_id = NEW.inquiry_id AND stage = 'request')
BEGIN SELECT RAISE(ABORT, 'approval requires original request quote'); END;
CREATE TRIGGER recommendation_has_no_quote BEFORE INSERT ON quotes WHEN EXISTS
  (SELECT 1 FROM inquiries WHERE id = NEW.inquiry_id AND kind = 'recommendation')
BEGIN SELECT RAISE(ABORT, 'recommendation requires conversion before quoting'); END;

CREATE TABLE approvals (
  id TEXT PRIMARY KEY NOT NULL,
  inquiry_id TEXT NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  quote_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  approved_by TEXT NOT NULL REFERENCES administrators(id),
  operation_key TEXT NOT NULL UNIQUE CHECK(length(operation_key) BETWEEN 1 AND 128),
  start_at INTEGER NOT NULL CHECK(start_at BETWEEN 0 AND 253402300799999),
  end_at INTEGER NOT NULL CHECK(end_at > start_at AND end_at <= 253402300799999),
  booking_deadline_at INTEGER CHECK(booking_deadline_at BETWEEN created_at + 1800000 AND created_at + 259200000 AND booking_deadline_at < start_at),
  arrangements_json TEXT NOT NULL CHECK(json_valid(arrangements_json) AND json_type(arrangements_json) = 'object'),
  mode TEXT NOT NULL CHECK(mode IN ('online','phone')),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  UNIQUE(inquiry_id, revision), UNIQUE(id, inquiry_id),
  FOREIGN KEY(quote_id, inquiry_id) REFERENCES quotes(id, inquiry_id),
  CHECK(mode = 'phone' OR booking_deadline_at IS NOT NULL)
) STRICT;
CREATE INDEX approvals_inquiry ON approvals(inquiry_id, revision DESC);
CREATE TRIGGER approval_authority BEFORE INSERT ON approvals WHEN NOT EXISTS
  (SELECT 1 FROM administrators WHERE id = NEW.approved_by AND role = 'tyson' AND enabled = 1)
  OR NOT EXISTS (SELECT 1 FROM quotes WHERE id = NEW.quote_id AND stage = 'approval')
BEGIN SELECT RAISE(ABORT, 'Tyson and an approval quote are required'); END;
CREATE TRIGGER approvals_immutable BEFORE UPDATE ON approvals
BEGIN SELECT RAISE(ABORT, 'approval revisions are immutable'); END;

CREATE TABLE calendar_allocations (
  id TEXT PRIMARY KEY NOT NULL,
  resource TEXT NOT NULL CHECK(resource = 'tyson'),
  inquiry_id TEXT REFERENCES inquiries(id),
  approval_id TEXT,
  kind TEXT NOT NULL CHECK(kind IN ('provisional','hold','reservation','block','buffer')),
  state TEXT NOT NULL CHECK(state IN ('active','released','historical')),
  start_at INTEGER NOT NULL CHECK(start_at BETWEEN 0 AND 253402300799999),
  end_at INTEGER NOT NULL CHECK(end_at > start_at AND end_at <= 253402300799999),
  expires_at INTEGER CHECK(expires_at > created_at AND expires_at <= 253402300799999),
  operation_key TEXT NOT NULL UNIQUE CHECK(length(operation_key) BETWEEN 1 AND 128),
  created_by TEXT NOT NULL REFERENCES administrators(id),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  FOREIGN KEY(approval_id, inquiry_id) REFERENCES approvals(id, inquiry_id),
  CHECK(kind NOT IN ('provisional','hold','reservation') OR inquiry_id IS NOT NULL),
  CHECK(kind NOT IN ('hold','reservation') OR approval_id IS NOT NULL),
  CHECK(kind NOT IN ('provisional','hold') OR expires_at IS NOT NULL),
  CHECK(kind <> 'provisional' OR expires_at <= created_at + 300000)
) STRICT;
CREATE INDEX allocation_conflicts ON calendar_allocations(resource, state, start_at, end_at);
CREATE INDEX allocation_expiry ON calendar_allocations(state, expires_at);
CREATE INDEX allocation_inquiry ON calendar_allocations(inquiry_id);
-- Keep the conflict predicate inside the write transaction, including concurrent callers.
-- Expired holds must be explicitly released by reconciliation before reallocation.
CREATE TRIGGER allocation_no_overlap_insert BEFORE INSERT ON calendar_allocations
WHEN NEW.state = 'active' AND EXISTS (SELECT 1 FROM calendar_allocations
  WHERE resource = NEW.resource AND state = 'active' AND start_at < NEW.end_at AND end_at > NEW.start_at)
BEGIN SELECT RAISE(ABORT, 'calendar interval conflicts'); END;
CREATE TRIGGER allocation_no_overlap_update BEFORE UPDATE ON calendar_allocations
WHEN NEW.state = 'active' AND EXISTS (SELECT 1 FROM calendar_allocations
  WHERE id <> NEW.id AND resource = NEW.resource AND state = 'active' AND start_at < NEW.end_at AND end_at > NEW.start_at)
BEGIN SELECT RAISE(ABORT, 'calendar interval conflicts'); END;

CREATE TABLE checkout_attempts (
  id TEXT PRIMARY KEY NOT NULL,
  inquiry_id TEXT NOT NULL REFERENCES inquiries(id),
  approval_id TEXT NOT NULL,
  generation INTEGER NOT NULL CHECK(generation > 0),
  environment TEXT NOT NULL CHECK(environment IN ('preview','live')),
  provider_session_id TEXT UNIQUE,
  provider_payment_id TEXT UNIQUE,
  replacement_operation_key TEXT NOT NULL UNIQUE CHECK(length(replacement_operation_key) BETWEEN 1 AND 128),
  state TEXT NOT NULL CHECK(state IN ('provisioning','open','expiry-pending','expired','paid','failed','unknown')),
  verified_at INTEGER CHECK(verified_at BETWEEN created_at AND 253402300799999),
  native_expires_at INTEGER NOT NULL CHECK(native_expires_at BETWEEN created_at + 1800000 AND created_at + 86400000),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  UNIQUE(inquiry_id, generation), UNIQUE(id, inquiry_id),
  FOREIGN KEY(approval_id, inquiry_id) REFERENCES approvals(id, inquiry_id)
) STRICT;
CREATE INDEX checkout_inquiry ON checkout_attempts(inquiry_id, generation DESC);
CREATE INDEX checkout_reconcile ON checkout_attempts(state, native_expires_at, id);

CREATE TABLE private_access (
  token_hash TEXT PRIMARY KEY NOT NULL CHECK(length(token_hash) = 64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  inquiry_id TEXT NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK(scope IN ('receipt','full-record','payment-only')),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  expires_at INTEGER NOT NULL CHECK(expires_at > created_at AND expires_at <= 253402300799999),
  revoked_at INTEGER CHECK(revoked_at BETWEEN created_at AND 253402300799999),
  CHECK(scope <> 'full-record' OR expires_at <= created_at + 86400000)
) STRICT;
CREATE INDEX private_access_inquiry ON private_access(inquiry_id, scope, expires_at);
CREATE INDEX private_access_expiry ON private_access(expires_at);

CREATE TABLE provider_events (
  id TEXT PRIMARY KEY NOT NULL,
  provider TEXT NOT NULL CHECK(provider IN ('stripe','resend','square','printful')),
  environment TEXT NOT NULL CHECK(environment IN ('preview','live')),
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL CHECK(length(payload_hash) = 64 AND payload_hash NOT GLOB '*[^0-9a-f]*'),
  state TEXT NOT NULL CHECK(state IN ('received','processing','processed','failed','ignored')),
  occurred_at INTEGER NOT NULL CHECK(occurred_at BETWEEN 0 AND 253402300799999),
  received_at INTEGER NOT NULL CHECK(received_at BETWEEN 0 AND 253402300799999),
  processed_at INTEGER CHECK(processed_at BETWEEN received_at AND 253402300799999),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at INTEGER CHECK(next_attempt_at BETWEEN 0 AND 253402300799999),
  exception_code TEXT CHECK(length(exception_code) <= 100),
  UNIQUE(provider, environment, provider_event_id)
) STRICT;
CREATE INDEX provider_events_due ON provider_events(state, next_attempt_at, id);

CREATE TABLE payments (
  id TEXT PRIMARY KEY NOT NULL,
  inquiry_id TEXT NOT NULL REFERENCES inquiries(id),
  checkout_id TEXT,
  provider TEXT NOT NULL CHECK(provider IN ('stripe','manual')),
  environment TEXT NOT NULL CHECK(environment IN ('preview','live')),
  provider_payment_id TEXT,
  operation_key TEXT NOT NULL UNIQUE CHECK(length(operation_key) BETWEEN 1 AND 128),
  provider_event_id TEXT REFERENCES provider_events(id),
  kind TEXT NOT NULL CHECK(kind IN ('deposit','balance','adjustment')),
  amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 9007199254740991),
  currency TEXT NOT NULL CHECK(currency = 'USD'),
  state TEXT NOT NULL CHECK(state IN ('pending','succeeded','failed','unknown')),
  occurred_at INTEGER NOT NULL CHECK(occurred_at BETWEEN 0 AND 253402300799999),
  received_at INTEGER NOT NULL CHECK(received_at BETWEEN 0 AND 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  UNIQUE(provider, environment, provider_payment_id), UNIQUE(id, inquiry_id),
  FOREIGN KEY(checkout_id, inquiry_id) REFERENCES checkout_attempts(id, inquiry_id),
  CHECK(kind <> 'deposit' OR amount_cents = 7500),
  CHECK(provider <> 'stripe' OR provider_payment_id IS NOT NULL)
) STRICT;
CREATE INDEX payments_inquiry ON payments(inquiry_id, received_at DESC, id DESC);
CREATE INDEX payments_reconcile ON payments(state, received_at, id);

CREATE TABLE refunds (
  id TEXT PRIMARY KEY NOT NULL,
  payment_id TEXT NOT NULL REFERENCES payments(id),
  provider_refund_id TEXT UNIQUE,
  operation_key TEXT NOT NULL UNIQUE CHECK(length(operation_key) BETWEEN 1 AND 128),
  provider_event_id TEXT REFERENCES provider_events(id),
  amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 9007199254740991),
  currency TEXT NOT NULL CHECK(currency = 'USD'),
  state TEXT NOT NULL CHECK(state IN ('pending','succeeded','failed','unknown')),
  requested_by TEXT NOT NULL REFERENCES administrators(id),
  occurred_at INTEGER CHECK(occurred_at BETWEEN 0 AND 253402300799999),
  received_at INTEGER NOT NULL CHECK(received_at BETWEEN 0 AND 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0)
) STRICT;
CREATE INDEX refunds_payment ON refunds(payment_id, received_at DESC, id DESC);
CREATE INDEX refunds_reconcile ON refunds(state, received_at, id);

CREATE TABLE credits (
  id TEXT PRIMARY KEY NOT NULL,
  original_payment_id TEXT NOT NULL REFERENCES payments(id),
  source_inquiry_id TEXT NOT NULL REFERENCES inquiries(id),
  target_inquiry_id TEXT REFERENCES inquiries(id),
  previous_credit_id TEXT UNIQUE REFERENCES credits(id),
  operation_key TEXT NOT NULL UNIQUE CHECK(length(operation_key) BETWEEN 1 AND 128),
  amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 9007199254740991),
  currency TEXT NOT NULL CHECK(currency = 'USD'),
  state TEXT NOT NULL CHECK(state IN ('available','transfer-pending','transferred','refund-pending','refunded')),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  updated_at INTEGER NOT NULL CHECK(updated_at BETWEEN created_at AND 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  FOREIGN KEY(original_payment_id, source_inquiry_id) REFERENCES payments(id, inquiry_id)
) STRICT;
CREATE INDEX credits_source ON credits(source_inquiry_id, state, id);
CREATE INDEX credits_target ON credits(target_inquiry_id, state, id);

CREATE TABLE change_requests (
  id TEXT PRIMARY KEY NOT NULL,
  inquiry_id TEXT NOT NULL REFERENCES inquiries(id),
  original_approval_id TEXT NOT NULL,
  replacement_approval_id TEXT,
  kind TEXT NOT NULL CHECK(kind IN ('cancel','reschedule','guide-cancel')),
  reason TEXT NOT NULL CHECK(length(reason) <= 2000),
  proposed_details_json TEXT CHECK(proposed_details_json IS NULL OR json_valid(proposed_details_json)),
  state TEXT NOT NULL CHECK(state IN ('requested','reviewing','approved','declined','withdrawn')),
  eligibility_decision TEXT CHECK(length(eligibility_decision) <= 2000),
  decided_by TEXT REFERENCES administrators(id),
  operation_key TEXT NOT NULL UNIQUE CHECK(length(operation_key) BETWEEN 1 AND 128),
  received_at INTEGER NOT NULL CHECK(received_at BETWEEN 0 AND 253402300799999),
  decided_at INTEGER CHECK(decided_at BETWEEN received_at AND 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  FOREIGN KEY(original_approval_id, inquiry_id) REFERENCES approvals(id, inquiry_id),
  FOREIGN KEY(replacement_approval_id, inquiry_id) REFERENCES approvals(id, inquiry_id)
) STRICT;
CREATE INDEX changes_inquiry ON change_requests(inquiry_id, received_at DESC, id DESC);
CREATE INDEX changes_review ON change_requests(state, received_at, id);

CREATE TABLE assets (
  id TEXT PRIMARY KEY NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  environment TEXT NOT NULL CHECK(environment IN ('preview','live')),
  mime_type TEXT NOT NULL CHECK(mime_type IN ('image/jpeg','image/png')),
  bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 8388608),
  width INTEGER NOT NULL CHECK(width > 0), height INTEGER NOT NULL CHECK(height > 0),
  checksum TEXT NOT NULL CHECK(length(checksum) = 64 AND checksum NOT GLOB '*[^0-9a-f]*'),
  source TEXT NOT NULL CHECK(length(source) <= 2000),
  license_credit TEXT NOT NULL CHECK(length(license_credit) <= 2000),
  visibility TEXT NOT NULL CHECK(visibility IN ('private','published')),
  created_by TEXT NOT NULL REFERENCES administrators(id),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  CHECK(width * height <= 20000000)
) STRICT;
CREATE INDEX assets_visibility ON assets(environment, visibility, created_at DESC, id DESC);

CREATE TABLE content (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('testimonial','page','service-readiness','current-prices')),
  environment TEXT NOT NULL CHECK(environment IN ('preview','live')),
  title TEXT NOT NULL CHECK(length(title) <= 80),
  body TEXT NOT NULL CHECK(kind <> 'testimonial' OR length(body) <= 500),
  settings_json TEXT NOT NULL CHECK(json_valid(settings_json) AND json_type(settings_json) = 'object'),
  asset_id TEXT REFERENCES assets(id),
  price_version_id TEXT REFERENCES price_versions(id),
  visibility TEXT NOT NULL CHECK(visibility IN ('draft','published','unpublished')),
  permission_to_publish INTEGER NOT NULL DEFAULT 0 CHECK(permission_to_publish IN (0,1)),
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK(is_demo IN (0,1)),
  updated_by TEXT NOT NULL REFERENCES administrators(id),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  updated_at INTEGER NOT NULL CHECK(updated_at BETWEEN created_at AND 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  CHECK(kind <> 'testimonial' OR visibility <> 'published' OR (asset_id IS NOT NULL AND permission_to_publish = 1)),
  CHECK(environment <> 'live' OR visibility <> 'published' OR is_demo = 0)
) STRICT;
CREATE INDEX content_public ON content(environment, kind, visibility, created_at DESC, id DESC);

CREATE TABLE square_cache (
  id TEXT PRIMARY KEY NOT NULL,
  square_item_id TEXT NOT NULL UNIQUE,
  featured INTEGER NOT NULL DEFAULT 0 CHECK(featured IN (0,1)),
  verified_url TEXT NOT NULL CHECK(verified_url LIKE 'https://%'),
  approved_image_url TEXT NOT NULL CHECK(approved_image_url LIKE 'https://%'),
  display_json TEXT NOT NULL CHECK(json_valid(display_json) AND json_type(display_json) = 'object'),
  refreshed_at INTEGER NOT NULL CHECK(refreshed_at BETWEEN 0 AND 253402300799999),
  fresh_until_at INTEGER NOT NULL CHECK(fresh_until_at = refreshed_at + 900000),
  stale_until_at INTEGER NOT NULL CHECK(stale_until_at = refreshed_at + 1800000),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0)
) STRICT;
CREATE INDEX square_featured ON square_cache(featured, stale_until_at, id);

CREATE TABLE outbox (
  id TEXT PRIMARY KEY NOT NULL,
  inquiry_id TEXT REFERENCES inquiries(id),
  event_key TEXT NOT NULL,
  recipient_key TEXT NOT NULL CHECK(length(recipient_key) BETWEEN 1 AND 254),
  template TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json) AND json_type(payload_json) = 'object'),
  state TEXT NOT NULL CHECK(state IN ('pending','sending','sent','delivered','bounced','failed','suppressed')),
  provider_message_id TEXT UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at INTEGER NOT NULL CHECK(next_attempt_at BETWEEN 0 AND 253402300799999),
  retry_until_at INTEGER NOT NULL CHECK(retry_until_at BETWEEN created_at AND created_at + 86400000),
  lease_until_at INTEGER CHECK(lease_until_at BETWEEN 0 AND 253402300799999),
  exception_code TEXT CHECK(length(exception_code) <= 100),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  updated_at INTEGER NOT NULL CHECK(updated_at BETWEEN created_at AND 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  UNIQUE(event_key, recipient_key, template)
) STRICT;
CREATE INDEX outbox_due ON outbox(state, next_attempt_at, id);
CREATE INDEX outbox_inquiry ON outbox(inquiry_id, created_at DESC, id DESC);

CREATE TABLE audit_entries (
  id TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT REFERENCES administrators(id),
  actor_kind TEXT NOT NULL CHECK(actor_kind IN ('administrator','customer','provider','system')),
  inquiry_id TEXT REFERENCES inquiries(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK(length(action) BETWEEN 1 AND 100),
  operation_key TEXT NOT NULL UNIQUE CHECK(length(operation_key) BETWEEN 1 AND 128),
  detail_json TEXT NOT NULL CHECK(json_valid(detail_json) AND json_type(detail_json) = 'object'),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  CHECK(actor_kind <> 'administrator' OR actor_id IS NOT NULL)
) STRICT;
CREATE INDEX audit_inquiry ON audit_entries(inquiry_id, created_at DESC, id DESC);
CREATE INDEX audit_chronology ON audit_entries(created_at DESC, id DESC);

-- Markers contain only opaque references and operation metadata, never contact data.
CREATE TABLE deletion_markers (
  id TEXT PRIMARY KEY NOT NULL,
  deleted_record_id TEXT NOT NULL UNIQUE,
  record_kind TEXT NOT NULL CHECK(record_kind IN ('inquiry','content','asset')),
  actor_id TEXT NOT NULL REFERENCES administrators(id),
  operation_key TEXT NOT NULL UNIQUE CHECK(length(operation_key) BETWEEN 1 AND 128),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999)
) STRICT;
CREATE INDEX deletion_replay ON deletion_markers(created_at, id);

CREATE TABLE usage_budgets (
  id TEXT PRIMARY KEY NOT NULL,
  resource TEXT NOT NULL CHECK(resource IN ('requests','d1-reads','d1-writes','d1-storage','r2-storage','r2-class-a','r2-class-b','resend','cpu')),
  window_start_at INTEGER NOT NULL CHECK(window_start_at BETWEEN 0 AND 253402300799999),
  window_end_at INTEGER NOT NULL CHECK(window_end_at > window_start_at AND window_end_at <= 253402300799999),
  measured_at INTEGER NOT NULL CHECK(measured_at BETWEEN 0 AND 253402300799999),
  used INTEGER NOT NULL CHECK(used >= 0), reserved INTEGER NOT NULL CHECK(reserved >= 0),
  limit_units INTEGER NOT NULL CHECK(limit_units > 0),
  backup_headroom INTEGER NOT NULL CHECK(backup_headroom >= 0 AND backup_headroom <= limit_units),
  state TEXT NOT NULL CHECK(state IN ('fresh','stale','unknown','paused')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  UNIQUE(resource, window_start_at)
) STRICT;
CREATE INDEX budgets_window ON usage_budgets(resource, window_end_at DESC, id DESC);

CREATE TABLE budget_reservations (
  id TEXT PRIMARY KEY NOT NULL,
  budget_id TEXT NOT NULL REFERENCES usage_budgets(id),
  operation_key TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK(purpose IN ('new-work','existing-work','backup')),
  units INTEGER NOT NULL CHECK(units > 0),
  state TEXT NOT NULL CHECK(state IN ('reserved','settled','released')),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  expires_at INTEGER NOT NULL CHECK(expires_at > created_at AND expires_at <= 253402300799999),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  UNIQUE(budget_id, operation_key)
) STRICT;
CREATE INDEX reservations_expiry ON budget_reservations(state, expires_at, id);

CREATE TABLE submission_counters (
  id TEXT PRIMARY KEY NOT NULL,
  scope TEXT NOT NULL CHECK(scope IN ('ip-hour','site-day')),
  subject_hash TEXT NOT NULL CHECK(length(subject_hash) = 64 AND subject_hash NOT GLOB '*[^0-9a-f]*'),
  window_start_at INTEGER NOT NULL CHECK(window_start_at BETWEEN 0 AND 253402300799999),
  expires_at INTEGER NOT NULL CHECK(expires_at > window_start_at AND expires_at <= window_start_at + 86400000),
  count INTEGER NOT NULL CHECK(count >= 0),
  UNIQUE(scope, subject_hash, window_start_at)
) STRICT;
CREATE INDEX counters_expiry ON submission_counters(expires_at, id);

CREATE TABLE backup_manifests (
  id TEXT PRIMARY KEY NOT NULL,
  schema_version INTEGER NOT NULL CHECK(schema_version > 0),
  object_key TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL CHECK(state IN ('pending','complete','failed','expired')),
  bytes INTEGER CHECK(bytes BETWEEN 0 AND 9007199254740991),
  checksum TEXT CHECK(length(checksum) = 64 AND checksum NOT GLOB '*[^0-9a-f]*'),
  record_count INTEGER CHECK(record_count >= 0),
  operation_key TEXT NOT NULL UNIQUE CHECK(length(operation_key) BETWEEN 1 AND 128),
  exception_code TEXT CHECK(length(exception_code) <= 100),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  completed_at INTEGER CHECK(completed_at BETWEEN created_at AND 253402300799999),
  retain_until_at INTEGER NOT NULL CHECK(retain_until_at BETWEEN created_at AND created_at + 604800000),
  CHECK(state <> 'complete' OR (checksum IS NOT NULL AND bytes IS NOT NULL AND completed_at IS NOT NULL))
) STRICT;
CREATE INDEX backups_retention ON backup_manifests(state, retain_until_at, id);
CREATE INDEX backups_recent ON backup_manifests(state, created_at DESC, id DESC);
CREATE TABLE backup_asset_references (
  backup_id TEXT NOT NULL REFERENCES backup_manifests(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  PRIMARY KEY(backup_id, asset_id)
) STRICT;
CREATE INDEX backup_assets ON backup_asset_references(asset_id, backup_id);
