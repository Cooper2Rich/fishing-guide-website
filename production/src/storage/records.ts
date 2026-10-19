/** Database rows are server-only. Never serialize these directly into HTTP responses or logs. */
type Created = { created_at: number };
type Versioned = { version: number };
type Identified = { id: string };
type Updated = { updated_at: number };
type Operation = { operation_key: string };
type Environment = 'preview' | 'live';
type Money = { amount_cents: number; currency: 'USD' };
type FinancialState = 'pending' | 'succeeded' | 'failed' | 'unknown';
export type BusinessState = 'requested' | 'preparing-approval' | 'awaiting-deposit' | 'confirmed'
  | 'expired-unpaid' | 'cancelled' | 'completed' | 'no-show';

export type AdministratorRow = Identified & Created & Versioned & {
  google_subject: string; role: 'tyson' | 'cooper'; enabled: 0 | 1;
};
export type SessionRow = Created & {
  token_hash: string; administrator_id: string; csrf_hash: string; authenticated_at: number;
  last_seen_at: number; expires_at: number; revoked_at: number | null;
};
export type InquiryRow = Identified & Created & Updated & Versioned & {
  reference: string; intent_key: string; kind: 'fishing' | 'electronics' | 'recommendation';
  name: string; email: string; phone: string | null; notes: string; details_json: string;
  source_recommendation_id: string | null; business_state: BusinessState; archived: 0 | 1;
  follow_up: string; received_at: number;
};
export type PriceVersionRow = Identified & Created & {
  currency: 'USD'; rates_json: string; created_by: string | null;
};
export type QuoteRow = Identified & Created & {
  inquiry_id: string; stage: 'request' | 'approval'; revision: number; price_version_id: string;
  original_quote_id: string | null; snapshot_json: string; currency: 'USD'; base_cents: number;
  surcharge_cents: number; total_cents: number; deposit_cents: 7500; balance_cents: number;
};
export type ApprovalRow = Identified & Created & Operation & {
  inquiry_id: string; quote_id: string; revision: number; approved_by: string; start_at: number;
  end_at: number; booking_deadline_at: number | null; arrangements_json: string; mode: 'online' | 'phone';
};
export type AllocationRow = Identified & Created & Versioned & Operation & {
  resource: 'tyson'; inquiry_id: string | null; approval_id: string | null;
  kind: 'provisional' | 'hold' | 'reservation' | 'block' | 'buffer';
  state: 'active' | 'released' | 'historical'; start_at: number; end_at: number;
  expires_at: number | null; created_by: string;
};
export type CheckoutRow = Identified & Created & Versioned & {
  inquiry_id: string; approval_id: string; generation: number; environment: Environment;
  provider_session_id: string | null; provider_payment_id: string | null;
  replacement_operation_key: string; state: 'provisioning' | 'open' | 'expiry-pending' | 'expired' | 'paid' | 'failed' | 'unknown';
  verified_at: number | null; native_expires_at: number;
};
export type AccessRow = Created & {
  token_hash: string; inquiry_id: string; scope: 'receipt' | 'full-record' | 'payment-only';
  expires_at: number; revoked_at: number | null;
};
export type ProviderEventRow = Identified & {
  provider: 'stripe' | 'resend' | 'square' | 'printful'; environment: Environment;
  provider_event_id: string; event_type: string; payload_hash: string;
  state: 'received' | 'processing' | 'processed' | 'failed' | 'ignored'; occurred_at: number;
  received_at: number; processed_at: number | null; attempts: number; next_attempt_at: number | null;
  exception_code: string | null;
};
export type PaymentRow = Identified & Versioned & Operation & Money & {
  inquiry_id: string; checkout_id: string | null; provider: 'stripe' | 'manual'; environment: Environment;
  provider_payment_id: string | null; provider_event_id: string | null; kind: 'deposit' | 'balance' | 'adjustment';
  state: FinancialState; occurred_at: number; received_at: number;
};
export type RefundRow = Identified & Versioned & Operation & Money & {
  payment_id: string; provider_refund_id: string | null; provider_event_id: string | null;
  state: FinancialState; requested_by: string; occurred_at: number | null; received_at: number;
};
export type CreditRow = Identified & Created & Updated & Versioned & Operation & Money & {
  original_payment_id: string; source_inquiry_id: string; target_inquiry_id: string | null;
  previous_credit_id: string | null; state: 'available' | 'transfer-pending' | 'transferred' | 'refund-pending' | 'refunded';
};
export type ChangeRow = Identified & Versioned & Operation & {
  inquiry_id: string; original_approval_id: string; replacement_approval_id: string | null;
  kind: 'cancel' | 'reschedule' | 'guide-cancel'; reason: string; proposed_details_json: string | null;
  state: 'requested' | 'reviewing' | 'approved' | 'declined' | 'withdrawn';
  eligibility_decision: string | null; decided_by: string | null; received_at: number; decided_at: number | null;
};
export type AssetRow = Identified & Created & Versioned & {
  object_key: string; environment: Environment; mime_type: 'image/jpeg' | 'image/png'; bytes: number;
  width: number; height: number; checksum: string; source: string; license_credit: string;
  visibility: 'private' | 'published'; created_by: string;
};
export type ContentRow = Identified & Created & Updated & Versioned & {
  kind: 'testimonial' | 'page' | 'service-readiness' | 'current-prices'; environment: Environment;
  title: string; body: string; settings_json: string; asset_id: string | null; price_version_id: string | null;
  visibility: 'draft' | 'published' | 'unpublished'; permission_to_publish: 0 | 1; is_demo: 0 | 1; updated_by: string;
};
export type SquareCacheRow = Identified & Versioned & {
  square_item_id: string; featured: 0 | 1; verified_url: string; approved_image_url: string;
  display_json: string; refreshed_at: number; fresh_until_at: number; stale_until_at: number;
};
export type OutboxRow = Identified & Created & Updated & Versioned & {
  inquiry_id: string | null; event_key: string; recipient_key: string; template: string; payload_json: string;
  state: 'pending' | 'sending' | 'sent' | 'delivered' | 'bounced' | 'failed' | 'suppressed';
  provider_message_id: string | null; attempts: number; next_attempt_at: number; retry_until_at: number;
  lease_until_at: number | null; exception_code: string | null;
};
export type AuditRow = Identified & Created & Operation & {
  actor_id: string | null; actor_kind: 'administrator' | 'customer' | 'provider' | 'system';
  inquiry_id: string | null; action: string; detail_json: string;
};
export type DeletionRow = Identified & Created & Operation & {
  deleted_record_id: string; record_kind: 'inquiry' | 'content' | 'asset'; actor_id: string;
};
export type BudgetRow = Identified & Versioned & {
  resource: 'requests' | 'd1-reads' | 'd1-writes' | 'd1-storage' | 'r2-storage' | 'r2-class-a' | 'r2-class-b' | 'resend' | 'cpu';
  window_start_at: number; window_end_at: number; measured_at: number; fresh_until_at: number; used: number; reserved: number;
  limit_units: number; backup_headroom: number; state: 'fresh' | 'stale' | 'unknown' | 'paused';
};
export type ReservationRow = Identified & Created & Versioned & Operation & {
  budget_id: string; purpose: 'new-work' | 'existing-work' | 'backup'; units: number;
  state: 'reserved' | 'settled' | 'released'; expires_at: number;
  media_units?: number;
};
export type CounterRow = Identified & {
  scope: 'ip-hour' | 'site-day'; subject_hash: string; window_start_at: number; expires_at: number; count: number;
};
export type BackupRow = Identified & Created & Operation & {
  schema_version: number; object_key: string; state: 'pending' | 'complete' | 'failed' | 'expired';
  bytes: number | null; checksum: string | null; record_count: number | null; exception_code: string | null;
  completed_at: number | null; retain_until_at: number;
};
export interface Tables {
  administrators: AdministratorRow; sessions: SessionRow; inquiries: InquiryRow; price_versions: PriceVersionRow;
  quotes: QuoteRow; approvals: ApprovalRow; calendar_allocations: AllocationRow; checkout_attempts: CheckoutRow;
  private_access: AccessRow; provider_events: ProviderEventRow; payments: PaymentRow; refunds: RefundRow;
  customer_link_issuances: { id: string; nonce: string; token_hash: string; approval_id: string; created_by: string | null; operation_key: string; key_version: 1 };
  customer_sessions: { token_hash: string; access_hash: string; created_at: number; expires_at: number; revoked_at: number | null };
  credits: CreditRow; change_requests: ChangeRow; assets: AssetRow; content: ContentRow; square_cache: SquareCacheRow;
  outbox: OutboxRow; audit_entries: AuditRow; deletion_markers: DeletionRow; usage_budgets: BudgetRow;
  budget_reservations: ReservationRow; submission_counters: CounterRow; backup_manifests: BackupRow;
  backup_asset_references: { backup_id: string; asset_id: string };
}
