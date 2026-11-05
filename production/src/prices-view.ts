import type { PriceVersion } from './domain/quotes.ts';
import { PRICE_FIELDS } from './prices.ts';
import { escapeWorkspace as e } from './workspace-view.ts';
import { decimalUsd } from './domain/money.ts';

export function priceBody(prices: PriceVersion | null, csrf: string, fields: Record<string, string> = {}, error = ''): string {
  const value = (key: typeof PRICE_FIELDS[number][0]) => {
    if (!prices) return fields[key] ?? '';
    const amount = key === 'extraOne' ? prices.rates[key] : prices.rates.base[key];
    return fields[key] ?? decimalUsd(amount);
  };
  return `<p>Enter rates in USD. Fishing base rates cover 1–2 anglers. All service totals must cover the fixed $75 deposit; extra-angler rates cannot be negative. Electronics has no fishing-party surcharge.</p>
    <p>Saving changes public prices and future estimates. Submitted requests, approvals and paid reservations retain their original quotes and references.</p>
    ${error ? `<div class="workspace-error" role="alert"><h2>Save needs review</h2><p>${e(error)}</p><p>Your draft is preserved below. Current price version: ${e(prices?.id ?? 'unavailable')}. Copy your draft before <a href="/guide/prices">reloading current rates</a>.</p></div>` : ''}
    <form method="post" action="/guide/prices" novalidate><input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="version" value="${e(fields.version ?? prices?.id ?? '')}"><input type="hidden" name="operation" value="${e(fields.operation ?? crypto.randomUUID())}"><input type="hidden" name="extraTwo" value="${e(fields.extraTwo ?? (prices ? decimalUsd(prices.rates.extraTwo) : ''))}">
    ${PRICE_FIELDS.map(([key, label]) => `<div class="field"><label for="${key}">${label} · USD (required)</label><input id="${key}" name="${key}" type="text" inputmode="decimal" maxlength="17" required value="${e(value(key))}"></div>`).join('')}
    <button class="button button-primary"${prices ? '' : ' disabled'}>Save trip prices</button></form><p>Current published price version: ${e(prices?.id ?? 'unavailable')}</p>`;
}
