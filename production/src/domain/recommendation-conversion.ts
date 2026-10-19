import { validateBooking } from './validation.ts';
import type { BookingInput, RecommendationInput } from './validation.ts';
import { createRequestQuote } from './quotes.ts';
import type { PriceVersion, RequestQuote } from './quotes.ts';
import type { ServiceContext } from './services.ts';

export type RecommendationSource = Readonly<{ id: string; input: RecommendationInput }>;
/** A linked draft, never approval or checkout authority. Staff persistence must retain
 * sourceRecommendationId and the source record; only Tyson can resolve feasibility,
 * approve a final quote, destination, arrangements and calendar slot later. */
export type RecommendationConversionDraft = Readonly<{
  sourceRecommendationId: string;
  originalWater: Readonly<{ water: string; otherWater: string }>;
  booking: BookingInput;
  requestQuote: RequestQuote;
  state: 'awaiting-tyson-feasibility-and-slot-approval';
}>;
const offeredWaters: Readonly<Record<string, string>> = {
  'Lake Athens': 'lake-athens', 'Purtis Creek State Park Lake': 'purtis-creek', 'Cedar Creek Reservoir': 'cedar-creek',
};
export function draftRecommendationConversion(source: RecommendationSource, fields: Readonly<Record<string, unknown>>,
  context: ServiceContext & { today: string }, prices: PriceVersion, requestId: string): RecommendationConversionDraft {
  if (!source.id || source.input.kind !== 'recommendation') throw new Error('Original recommendation required.');
  const booking = validateBooking(fields, context);
  if (!booking.ok) throw new Error('Complete valid booking details and a callback phone are required.');
  const selection = booking.value.selection;
  if (selection.kind !== 'fishing') throw new Error('A lake recommendation converts to a fishing discussion.');
  if (!offeredWaters[source.input.water] && selection.species !== 'bass') {
    throw new Error('Other East Texas waters support bass feasibility discussions only.');
  }
  if (selection.lake !== 'discussion' && offeredWaters[source.input.water] !== selection.lake) {
    throw new Error('Retain the recommended water. Select discussion for explicit Tyson feasibility review; do not silently substitute another lake.');
  }
  const quote = createRequestQuote(requestId, 1, selection, prices, prices.id, { ...context, date: booking.value.preferredDate });
  if (!quote.ok) throw new Error('A current server quote is required.');
  return Object.freeze({ sourceRecommendationId: source.id,
    originalWater: Object.freeze({ water: source.input.water, otherWater: source.input.otherWater }), booking: booking.value,
    requestQuote: quote.quote, state: 'awaiting-tyson-feasibility-and-slot-approval' });
}
