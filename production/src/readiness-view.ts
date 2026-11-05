import { SEASONAL_SERVICES, chicagoDate, readinessContext } from './readiness-policy.ts';
import type { Readiness } from './readiness-policy.ts';
const e = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
export function seasonalDetails(readiness: Readiness, now: number, cards = false): string {
  const active = readinessContext(readiness, chicagoDate(now)).seasonalWindows ?? [];
  return SEASONAL_SERVICES.map(([, label, species, lake]) => {
    const entry = readiness.entries.find(item => item.species === species && item.lake === lake);
    const open = entry && active.includes(entry);
    const dates = entry?.startsOn ? `<p>Season dates (inclusive): ${e(entry.startsOn)} through ${e(entry.endsOn)}.</p>` : '';
    const details = entry ? `<p>Approach: ${e(entry.approach || 'To be agreed with Tyson')}<br>Equipment: ${e(entry.equipment || 'To be agreed with Tyson')}</p>` : '';
    const query = `?type=${species}&lake=${lake}`;
    return `<article class="seasonal-readiness ${cards ? `seasonal-trip-card${species === 'white-bass-hybrids' ? ' seasonal-trip-dark' : ''}` : 'content-rule'}" id="${species}-${lake}">${species === 'white-bass-hybrids' ? '<span id="white-bass-hybrids"></span>' : ''}<h2>${e(label)}</h2><p>${open ? 'Request a date within this season.' : entry?.open && entry.endsOn < chicagoDate(now) ? 'Season expired · call or request a new preferred date.' : 'Dates to be confirmed. Call or request a preferred date.'}</p>${dates}${details}<p>${species === 'crappie' ? 'Half-day or full-day. Live bait over brush piles; rods and live bait included; limited instruction.' : 'Half-day only. Approach and equipment are confirmed with Tyson before booking.'}</p><div class="button-row">${`<a class="button button-primary" href="/book-a-trip/half-day${query}">Request half day</a>${species === 'crappie' ? `<a class="button button-secondary" href="/book-a-trip/full-day${query}">Request full day</a>` : ''}`}<a class="button button-secondary" href="tel:+19032863878">Call Tyson</a></div></article>`;
  }).join('');
}
export function readinessBody(readiness: Readiness | null, csrf: string, canSave: boolean, now: number, fields: Record<string, string> = {}, error = ''): string {
  const value = (key: string, field: string, fallback: string) => e(fields[`${key}-${field}`] ?? fallback);
  return `<p>Only Tyson can configure seasonal request readiness. Cooper can review these settings. Closing a service prevents future approvals, but customers may still call or send an unconfirmed seasonal request. Exact hours, meeting arrangements and personal-gear permission are set on each approval.</p>
    <p>Crappie: Lake Athens or Cedar Creek, half/full day. White Bass / Hybrids: Cedar Creek, half day only. No seasonal Purtis Creek trips.</p>
    ${error ? `<div class="workspace-error" role="alert"><h2>Save needs review</h2><p>${e(error)}</p><p>Your draft is preserved. Current version: ${e(readiness?.id ?? 'unavailable')}. Copy your draft before <a href="/guide/services">reloading current settings</a>.</p></div>` : ''}
    ${readiness ? seasonalDetails(readiness, now) : '<p>Current readiness is unavailable; seasonal approval stays unavailable; customers may call or request a preferred date.</p>'}
    <form method="post" action="/guide/services" novalidate><input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="version" value="${e(fields.version ?? readiness?.id ?? '')}"><input type="hidden" name="operation" value="${e(fields.operation ?? crypto.randomUUID())}">
    ${SEASONAL_SERVICES.map(([key, label, species, lake]) => {
      const entry = readiness?.entries.find(item => item.species === species && item.lake === lake);
      return `<fieldset${canSave ? '' : ' disabled'}><legend>${e(label)}</legend><div class="field"><label for="${key}-open">Approval readiness</label><select id="${key}-open" name="${key}-open">${['closed', 'open'].map(state => `<option value="${state}"${(fields[`${key}-open`] ?? (entry?.open ? 'open' : 'closed')) === state ? ' selected' : ''}>${state === 'open' ? 'Open within configured dates' : 'Dates pending · call or request'}</option>`).join('')}</select></div>
        ${['startsOn', 'endsOn'].map(field => `<div class="field"><label for="${key}-${field}">${field === 'startsOn' ? 'First eligible date' : 'Last eligible date'} (inclusive)</label><input type="date" id="${key}-${field}" name="${key}-${field}" value="${value(key, field, entry?.[field as 'startsOn' | 'endsOn'] ?? '')}"></div>`).join('')}
        ${['approach', 'equipment'].map(field => `<div class="field"><label for="${key}-${field}">${field === 'approach' ? 'Approach' : 'Required equipment / inclusions'} (required to open; up to 2,000 characters)</label><textarea rows="3" maxlength="2000" id="${key}-${field}" name="${key}-${field}">${value(key, field, entry?.[field as 'approach' | 'equipment'] ?? '')}</textarea></div>`).join('')}</fieldset>`;
    }).join('')}
    ${canSave ? `<button class="button button-primary"${readiness ? '' : ' disabled'}>Save seasonal readiness as Tyson</button>` : '<p>View only. Tyson must sign in to save seasonal configuration.</p>'}</form><p>Current service version: ${e(readiness?.id ?? 'unavailable')}</p>`;
}
