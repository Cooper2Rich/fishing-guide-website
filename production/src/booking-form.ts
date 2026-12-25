import type { ServiceContext } from './domain/services.ts';
import { lakePhoto, layout } from './public-pages.ts';
import { bookingTerms } from './booking-policy.ts';
import type { FieldErrors, ServiceSelection } from './domain/services.ts';
import type { QuoteBreakdown } from './domain/quotes.ts';
import type { SafeReceipt } from './booking-store.ts';
import { formatUsd as money } from './domain/money.ts';
import { openTripSeasons, publishedTrips } from './domain/trip-offerings.ts';

export const escapeHtml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
export function breakdownHtml(b: QuoteBreakdown): string {
  const selection = b.selection;
  const lakes: Record<string, string> = { 'lake-athens': 'Lake Athens', 'purtis-creek': 'Purtis Creek', 'cedar-creek': 'Cedar Creek', discussion: 'Discussion / no preference' };
  const service = selection.kind === 'electronics' ? `${selection.tripName ?? 'Electronics set-up'} · ${selection.meetingArea ?? 'Athens area'}`
    : `${selection.tripName ?? (selection.species === 'crappie' ? 'Crappie' : selection.species === 'white-bass-hybrids' ? 'White Bass / Hybrids' : 'Bass fishing')} · ${selection.duration === 'half-day' ? 'Half-day' : 'Full-day'} · ${selection.lakeName ?? lakes[selection.lake] ?? selection.lake} · ${selection.partySize} ${selection.partySize === 1 ? 'angler' : 'anglers'}`;
  return `<div class="quote-summary"><h2>Trip estimate</h2><p>${escapeHtml(service)}</p><dl><dt>Base service</dt><dd>${money(b.baseCents)}</dd><dt>Additional anglers (${b.additionalAnglers})</dt><dd>${money(b.surchargeCents)}</dd><dt>Estimated total · USD</dt><dd><strong>${money(b.totalCents)}</strong></dd><dt>Future online deposit (if used)</dt><dd>${money(b.depositCents)}</dd><dt>Remaining balance</dt><dd>${money(b.balanceCents)}</dd></dl><p>No payment is collected with this request.</p></div>`;
}
export function selectionFromInputs(inputs: Readonly<Record<string, string>>): ServiceSelection {
  return inputs.kind === 'electronics' ? { kind: 'electronics', location: 'athens-area', ...(inputs.tripId && inputs.tripId !== 'electronics' ? { tripId:inputs.tripId } : {}) }
    : { kind: 'fishing', species: inputs.species, lake: inputs.lake, duration: inputs.duration, partySize: Number(inputs.partySize) } as ServiceSelection;
}

export function bookingForm(path: string, inputs: Readonly<Record<string, string>>, errors: FieldErrors,
  token: string, estimateToken: string, estimate?: QuoteBreakdown, notice = '', available = true, context: ServiceContext = {}): string {
  const e = escapeHtml;
  const electronic = inputs.kind === 'electronics';
  const offered = publishedTrips(context.catalog).filter(trip => trip.kind === inputs.kind);
  const chosen = offered.find(trip => trip.id === (electronic ? inputs.tripId || 'electronics' : inputs.species));
  const fieldError = (key: string) => errors[key] ? `<p class="field-error" id="${key}-error">${e(errors[key]!)}</p>` : '';
  const attrs = (key: string) => `id="${key}" name="${key}"${errors[key] ? ` aria-invalid="true" aria-describedby="${key}-error"` : ''}`;
  const input = (key: string, label: string, type: string, max: number, required = true) => `<div class="form-field"><label for="${key}">${label}${required ? ' (required)' : ''}</label><input ${attrs(key)} type="${type}" value="${e(inputs[key] ?? '')}" maxlength="${max}"${required ? ' required' : ''}>${fieldError(key)}</div>`;
  const area = (key: string, label: string) => `<div class="form-field"><label for="${key}">${label}</label><textarea ${attrs(key)} maxlength="2000" rows="3">${e(inputs[key] ?? '')}</textarea>${fieldError(key)}</div>`;
  const seasonalAvailable = (species: string) => (context.requestOnly || context.seasonalWindows?.some(window => window.species === species
    && (inputs.lake === 'discussion' || !inputs.lake || window.lake === inputs.lake)))
    && !(species === 'white-bass-hybrids' && inputs.duration === 'full-day');
  const disabledOption = (key: string, value: string) => key === 'species' && value !== 'bass' ? !seasonalAvailable(value)
    : key === 'duration' ? value === 'full-day' && inputs.species === 'white-bass-hybrids'
      : key === 'lake' && value !== 'discussion' && inputs.species !== 'bass'
        && (context.requestOnly ? value === 'purtis-creek' || inputs.species === 'white-bass-hybrids' && value !== 'cedar-creek' : !context.seasonalWindows?.some(window => window.species === inputs.species && window.lake === value));
  const select = (key: string, label: string, options: readonly (readonly [string, string])[]) => `<div class="form-field"><label for="${key}">${label}</label><select ${attrs(key)}>
    ${context.catalog && inputs[key] && !options.some(([value]) => value === inputs[key]) ? '<option selected disabled>Previous choice is unavailable</option>' : ''}
    ${options.map(([value, text]) => `<option value="${e(value)}"${inputs[key] === value ? ' selected' : ''}${!context.catalog && disabledOption(key, value) ? ' disabled' : ''}>${e(text)}</option>`).join('')}</select>${fieldError(key)}</div>`;
  const hidden = (key: string, value: string) => `<input type="hidden" name="${key}" value="${e(value)}">`;
  const errorList = Object.entries(errors).length ? `<div class="form-notice" role="alert"><h2>Check your request</h2><ul>${Object.entries(errors).map(([key, value]) => `<li><a href="#${key}">${e(value)}</a></li>`).join('')}</ul></div>` : '';
  const durations = ([['half-day','Half-day'],['full-day','Full-day']] as const).filter(([id]) => !chosen || (id === 'half-day' ? chosen.halfDay : chosen.fullDay) !== null);
  const fishing = select('species', 'Experience', context.catalog ? offered.map(trip => [trip.id,trip.name]) : [['bass', 'Bass fishing'], ['crappie', seasonalAvailable('crappie') ? 'Crappie · request availability' : 'Crappie · call-only'], ['white-bass-hybrids', seasonalAvailable('white-bass-hybrids') ? 'White Bass / Hybrids · request availability' : 'White Bass / Hybrids · call-only']])
    + select('duration', 'Trip package', durations)
    + select('lake', 'Lake or discussion preference', [['discussion', 'Discussion / no preference'], ...(context.catalog ? chosen?.lakes.map(lake => [lake.id,lake.name] as const) ?? [] : [['lake-athens', 'Lake Athens'], ['purtis-creek', 'Purtis Creek'], ['cedar-creek', 'Cedar Creek']] as const)])
    + select('partySize', 'Anglers', [['1', '1 angler'], ['2', '2 anglers'], ['3', '3 anglers']])
    + select('equipment', 'Gear arrangements', [['provided', inputs.species === 'bass' ? 'Use provided rods, tackle and artificial lures' : 'Use equipment in current seasonal arrangements'], ['personal', 'Request permission to bring personal equipment']])
    + `<p>For personal gear, describe what you want to bring below. I must approve it before it comes aboard.</p>`
    + area('equipmentNotes', 'Personal equipment details (used only for personal gear)');
  const seasonal = !electronic && (context.catalog ? chosen?.seasonMode !== 'year-round' : inputs.species !== 'bass');
  const windows = context.catalog ? chosen && openTripSeasons(chosen).filter(w => !context.today || w.endsOn >= context.today) || [] : (context.seasonalWindows ?? []).filter(w => w.species === inputs.species);
  const details = seasonal ? windows.filter(w => inputs.lake === 'discussion' || w.lake === inputs.lake).map(w => `<div class="content-rule"><h2>Current seasonal arrangements</h2><p>${e(chosen?.lakes.find(lake => lake.id === w.lake)?.name ?? (w.lake === 'lake-athens' ? 'Lake Athens' : 'Cedar Creek'))}: ${e(w.startsOn)} through ${e(w.endsOn)} (inclusive).</p><p>Approach: ${e(w.approach)}</p><p>Equipment: ${e(w.equipment)}</p></div>`).join('') : '';
  const body = `<section class="page-heading page-split container"><div class="hero-copy"><p class="eyebrow">YOUR NEXT GOOD DAY</p><h1>${chosen ? e(chosen.name) : electronic ? 'Request an appointment' : 'Request a fishing trip.'}</h1><p class="page-description">${chosen ? e(chosen.description) : electronic ? 'Your boat. Your electronics. A personal Athens-area appointment.' : 'Choose an experience, lake and preferred date. Seasonal dates, conditions, approach and equipment require Tyson’s confirmation; a request does not guarantee availability.'}</p></div>${lakePhoto('cedar-creek')}</section>
    ${notice || errorList ? `<section class="container">${notice ? `<div class="form-notice" role="status">${e(notice)}</div>` : ''}${errorList}</section>` : ''}
    <section class="container request-layout"><div>
    <form action="${e(path)}" method="post" novalidate>${hidden('intent', token)}${hidden('estimate', estimateToken)}${hidden('kind', inputs.kind ?? 'fishing')}
    <h2>Your request</h2><p>Unpaid requests are open. Online booking and payment are unavailable. Tyson checks requests daily; no customer email or staff email alert is sent while email is disabled. Call <a href="tel:+19032863878">(903) 286-3878</a> for booking and payment arrangements. Sending this form does not reserve a date.</p>${electronic ? (context.catalog ? select('tripId','Appointment',offered.map(trip => [trip.id,trip.name])) + `<p>Meeting area: ${e(chosen?.meetingArea ?? 'Ask Tyson')}. Tyson will confirm the appointment arrangements.</p>` : '<p>Electronics set-up has no fishing-party surcharge. Review the current estimate below. I confirm appointment length and Athens-area meeting arrangements.</p>') : fishing}
    ${input('date', 'Preferred date', 'date', 10)}<p>A preferred date does not reserve a calendar slot.</p>
    <h2>How I can reach you</h2>${input('name', 'Name', 'text', 100)}${input('email', 'Email', 'email', 254)}${input('phone', 'Callback phone', 'tel', 40)}
    ${electronic ? area('appointmentNotes', 'Boat, electronics makes/models and Athens-area meeting notes (optional)') : ''}${area('notes', 'Other notes (optional)')}
    <div class="button-row"><button class="button button-secondary" type="submit" name="action" value="estimate">Update estimate</button><button class="button button-primary" type="submit" name="action" value="submit"${!available || !estimate ? ' disabled' : ''}>Send request</button></div>
    <p>Changing the service or angler count requires reviewing an updated estimate before sending.</p></form></div>
    <aside>${details}${estimate ? breakdownHtml(estimate) : '<h2>Estimate unavailable</h2><p>Correct the service selection, or call me about seasonal trips.</p>'}<div class="content-rule"><h2>Before your trip</h2><p>${electronic ? 'Have your boat and electronics information ready. I’ll agree the meeting point, equipment and appointment length with you.' : `${seasonal ? inputs.species === 'crappie' ? 'Crappie uses live bait over brush piles; rods and live bait included, with limited instruction. Equipment and seasonal availability are confirmed with Tyson before booking.' : 'Confirm the seasonal approach and equipment with Tyson before booking.' : 'Rods, tackle and artificial lures are provided for bass fishing.'} Bring water, your required fishing license, weather-appropriate clothing and sun protection. Optional snacks should fit inside a gallon-sized Ziploc bag. Purtis Creek state-park license exceptions depend on the final destination; confirm current rules with me.`}</p></div><div class="content-rule"><h2>Booking and payment</h2>${bookingTerms}<p><a href="/booking-terms">Cancellation and refund policy</a> · <a href="/privacy">Privacy policy</a></p></div><div class="content-rule"><h2>A request is the beginning.</h2><p>Call to book or send an unpaid request. I confirm availability, exact hours, destination, gear and meeting point. This request does not reserve a date. You’ll see a receipt here; no email is sent to you at this stage.</p><a href="tel:+19032863878">Call Tyson at (903) 286-3878</a></div></aside></section>`;
  return layout(path, electronic ? 'Electronics request' : 'Fishing request', body);
}

export function receiptPage(receipt: SafeReceipt): string {
  return layout('/book-a-trip', 'Request received', `<section class="page-heading container"><p class="eyebrow">THANK YOU</p><h1>Request received</h1><p class="page-description">Reference <strong>${escapeHtml(receipt.reference)}</strong></p></section><section class="container public-bottom"><p>Your request and original estimate are saved. A request does not reserve a date or confirm a booking. I’ll contact you to discuss availability and final arrangements. No payment is due now, and no email has been sent to you.</p><p>This receipt is available in this browser for 24 hours. Keep the reference for phone follow-up; the URL alone does not grant access.</p>${breakdownHtml(receipt.quote.breakdown)}<p>Preferred date: ${escapeHtml(receipt.quote.preferredDate)}. I’ll confirm exact hours and arrangements before approval.</p><a class="button button-primary" href="tel:+19032863878">Call Tyson at (903) 286-3878</a></section>`);
}
