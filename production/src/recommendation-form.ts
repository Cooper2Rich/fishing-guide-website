import { RECOMMENDATION_LAKES } from './domain/validation.ts';
import type { FieldErrors } from './domain/services.ts';
import type { RecommendationReceipt } from './recommendation-store.ts';
import { escapeHtml as e } from './booking-form.ts';
import { lakePhoto, layout } from './public-pages.ts';

export const RECOMMENDATION_PATH = '/lakes/other-texas';
export function recommendationForm(inputs: Readonly<Record<string, string>>, errors: FieldErrors, token: string, notice = '', available = true): string {
  const error = (key: string) => errors[key] ? `<p class="field-error" id="${key}-error">${e(errors[key]!)}</p>` : '';
  const attrs = (key: string) => `id="${key}" name="${key}"${errors[key] ? ` aria-invalid="true" aria-describedby="${key}-error"` : ''}`;
  const input = (key: string, label: string, type: string, max: number, required = false) => `<div class="form-field"><label for="${key}">${label}${required ? ' (required)' : ' (optional)'}</label><input ${attrs(key)} type="${type}" maxlength="${max}" value="${e(inputs[key] ?? '')}"${required ? ' required' : ''}>${error(key)}</div>`;
  const errorList = Object.keys(errors).length ? `<div class="form-notice" role="alert"><h2>Check your recommendation</h2><ul>${Object.entries(errors).map(([key, value]) => `<li><a href="#${key}">${e(value)}</a></li>`).join('')}</ul></div>` : '';
  return layout(RECOMMENDATION_PATH, 'Recommend an East Texas lake', `<section class="page-heading page-split container"><div class="hero-copy"><p class="eyebrow">OTHER EAST TEXAS WATERS</p><h1>A lake in mind?</h1><p class="page-description">Recommend a lake. I’ll discuss whether a bass fishing trip can work.</p></div>${lakePhoto('other-texas')}</section>
    ${notice || errorList ? `<section class="container">${notice ? `<div class="form-notice" role="status">${e(notice)}</div>` : ''}${errorList}</section>` : ''}
    <section class="container request-layout recommendation-layout"><div><form action="${RECOMMENDATION_PATH}" method="post" novalidate>
    <input type="hidden" name="intent" value="${e(token)}"><h2>Your recommendation</h2>
    <div class="form-field"><label for="water">East Texas lake (required)</label><select ${attrs('water')} required><option value="">Choose a lake</option>${[...RECOMMENDATION_LAKES, 'other'].map(water => `<option value="${e(water)}"${inputs.water === water ? ' selected' : ''}>${water === 'other' ? 'Other East Texas lake / town' : e(water)}</option>`).join('')}</select>${error('water')}</div>
    <div class="form-field"><label for="otherWater">Lake name and nearby town (required when Other is selected)</label><input ${attrs('otherWater')} type="text" maxlength="120" value="${e(inputs.otherWater ?? '')}">${error('otherWater')}</div>
    ${input('name', 'Name', 'text', 100, true)}${input('email', 'Email', 'email', 254, true)}${input('phone', 'Phone', 'tel', 40)}
    <div class="form-field"><label for="notes">Notes (optional)</label><textarea ${attrs('notes')} maxlength="2000" rows="3">${e(inputs.notes ?? '')}</textarea>${error('notes')}</div>
    <button class="button button-primary" type="submit"${available ? '' : ' disabled'}>Send recommendation</button></form></div>
    <aside><h2>Let’s explore the possibility.</h2><p>This is a lake recommendation. It does not promise access, reserve a date or confirm a trip. A listed border lake does not authorize guiding outside Texas.</p><p>Only your name and email are required for contact. No payment is collected and no customer email is sent at this stage.</p><div class="content-rule"><h2>What happens next</h2><p>I review feasibility and contact you personally. A later trip request needs complete booking details, a callback phone and a quote, followed by my approval of the destination, arrangements and slot.</p><a href="tel:+19032863878">Call Tyson at (903) 286-3878</a></div></aside></section>`);
}
export function recommendationReceiptPage(receipt: RecommendationReceipt): string {
  return layout(RECOMMENDATION_PATH, 'Recommendation received', `<section class="page-heading container recommendation-receipt"><p class="eyebrow">THANK YOU</p><h1>Recommendation received</h1><p class="page-description">Reference <strong>${e(receipt.reference)}</strong></p></section><section class="container public-bottom recommendation-receipt"><h2>Your recommended water</h2><p>${e(receipt.water === 'other' ? receipt.otherWater : receipt.water)}</p><p>Your original recommendation is saved. I’ll discuss feasibility with you personally. This does not promise access, hold a date or confirm a booking. No payment is due and no email has been sent to you.</p><p>A later trip requires complete booking details, a callback phone, a quote and my approval of the destination, arrangements and slot.</p><p>This receipt is available in this browser for 24 hours. Keep the reference for phone follow-up; the URL alone does not grant access.</p><a class="button button-primary" href="tel:+19032863878">Call Tyson at (903) 286-3878</a></section>`);
}
