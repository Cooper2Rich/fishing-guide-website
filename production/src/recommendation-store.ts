import type { RecommendationInput } from './domain/validation.ts';
import { INTAKE_COSTS } from './booking-store.ts';
import { Capacity, DAY, SubmissionQuota } from './storage/capacity.ts';
import { Outbox } from './storage/outbox.ts';
import type { AtomicDatabase, PreparedDatabase } from './storage/repositories.ts';

/** No quote, contact details, checkout link or booking state in a recommendation receipt. */
export type RecommendationReceipt = Readonly<{ kind: 'recommendation'; reference: string; water: string; otherWater: string; receivedAt: number }>;
export async function acceptedRecommendation(db: PreparedDatabase, intentHash: string): Promise<RecommendationReceipt | null> {
  const row = await db.prepare(`SELECT i.reference,i.details_json,i.received_at FROM submission_receipts r
    JOIN inquiries i ON i.intent_key = r.intent_hash WHERE r.intent_hash = ? AND i.kind = 'recommendation' AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=i.id)`)
    .bind(intentHash).first<{ reference: string; details_json: string; received_at: number }>();
  if (!row) return null;
  const details = JSON.parse(row.details_json) as Pick<RecommendationInput, 'water' | 'otherWater'>;
  return { kind: 'recommendation', reference: row.reference, water: details.water, otherWater: details.otherWater, receivedAt: row.received_at };
}
export async function privateRecommendation(db: PreparedDatabase, reference: string, accessHash: string, now: number): Promise<RecommendationReceipt | null> {
  const row = await db.prepare(`SELECT i.intent_key FROM private_access a JOIN inquiries i ON i.id = a.inquiry_id
    WHERE a.token_hash = ? AND a.scope = 'receipt' AND i.reference = ? AND i.kind = 'recommendation' AND a.revoked_at IS NULL AND a.expires_at > ?`)
    .bind(accessHash, reference, now).first<{ intent_key: string }>();
  return row ? acceptedRecommendation(db, row.intent_key) : null;
}
export async function saveRecommendation(db: AtomicDatabase, input: RecommendationInput, intentHash: string,
  ipHash: string, accessHash: string, reference: string, now: number): Promise<RecommendationReceipt> {
  const prior = await acceptedRecommendation(db, intentHash); if (prior) return prior;
  const capacity = new Capacity(db);
  const queries = [new SubmissionQuota(db).acceptStatement(intentHash, reference, ipHash, now),
    ...capacity.reserveStatements(reference, 'new-work', INTAKE_COSTS, now, now + DAY),
    db.prepare(`INSERT INTO inquiries (id,reference,intent_key,kind,name,email,phone,notes,details_json,created_at,received_at,updated_at)
      VALUES (?,?,?,'recommendation',?,?,?,?,?,?,?,?)`).bind(reference, reference, intentHash, input.contact.name, input.contact.email,
        input.contact.phone || null, input.contact.notes, JSON.stringify({ water: input.water, otherWater: input.water === 'other' ? input.otherWater : '' }), now, now, now),
    db.prepare(`INSERT INTO private_access (token_hash,inquiry_id,scope,expires_at,revoked_at,created_at) VALUES (?,?,'receipt',?,NULL,?)`)
      .bind(accessHash, reference, now + DAY, now),
    new Outbox(db).enqueueStatement({ id: `${reference}-alert`, inquiryId: reference, eventKey: `${reference}:received`, recipientKey: 'tyson',
      template: 'staff-recommendation-received', payload: { reference, kind: 'recommendation' } }, now),
    ...INTAKE_COSTS.filter(cost => !cost.budgetId.includes('mail')).map(cost => capacity.finishStatement(reference, cost.budgetId, 'settled'))];
  try { await db.batch(queries); }
  catch (error) { const winner = await acceptedRecommendation(db, intentHash); if (winner) return winner; throw error; }
  const receipt = await acceptedRecommendation(db, intentHash);
  if (!receipt) throw new Error('No durable recommendation receipt.');
  return receipt;
}
