import type { RuntimeEnv } from './env.ts';
import type { StaffActor } from './staff-auth.ts';
import type { InquiryRow, QuoteRow } from './storage/records.ts';
import type { Page } from './storage/repositories.ts';
import type { WorkspaceFilter } from './workspace-store.ts';
import { layout } from './public-pages.ts';
import { formatUsd as money } from './domain/money.ts';

export const escapeWorkspace = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const e = escapeWorkspace;
export const recordPath = (id: string) => `/guide/requests/${encodeURIComponent(id)}`;
const areaLinks = [['/guide/requests', 'Requests'], ['/guide/phone', 'Phone booking'], ['/guide/calendar', 'Calendar'], ['/guide/prices', 'Trip prices'], ['/guide/photos', 'Photos'], ['/guide/testimonials', 'Testimonials'], ['/guide/featured', 'Featured merchandise'], ['/guide/history', 'History/Exports'], ['/guide/services', 'Seasonal readiness'], ['/guide/status', 'Service status'], ['/guide/backups', 'Backups and recovery']] as const;
const providers = [['SQUARE_DASHBOARD_URL', 'Square'], ['PRINTFUL_DASHBOARD_URL', 'Printful'], ['STRIPE_DASHBOARD_URL', 'Stripe']] as const;
export function configuredDashboards(env: RuntimeEnv): string {
  return providers.map(([key, label]) => {
    const raw = env[key]; if (!raw) return '';
    try { const url = new URL(raw); if (url.protocol !== 'https:' || url.username || url.password) return '';
      return `<a href="${e(url.href)}" rel="noreferrer">${label} dashboard</a>`;
    } catch { return ''; }
  }).join('');
}
export function workspacePage(title: string, body: string, actor: StaffActor, env: RuntimeEnv, path: string, status = 200): Response {
  return new Response(layout('/guide', title, `<section class="container workspace"><p class="eyebrow">PRIVATE WORKSPACE · ${actor.role === 'tyson' ? 'TYSON' : 'COOPER'}</p>
    <h1>${e(title)}</h1><nav class="workspace-nav" aria-label="Workspace areas">${areaLinks.map(([href, label]) => `<a href="${href}"${path === href ? ' aria-current="page"' : ''}>${label}</a>`).join('')}${configuredDashboards(env)}</nav>
    <p class="workspace-notice">Unpaid request intake is open. Tyson must check /guide/requests DAILY; no email alert is sent while email is disabled. Online booking and payment remain unavailable; call to arrange follow-up. Requests do not reserve a date. Phone arrangements require Tyson's explicit schedule confirmation. Archive and follow-up never confirm a slot.</p>
    ${body}<div class="workspace-session"><form method="post" action="/guide/logout"><input type="hidden" name="csrf" value="${actor.csrf}"><button class="button button-secondary">Sign out</button></form><a href="/guide/login?recent=1">Sign in again</a><a href="/">Return home</a></div></section>`).replace('</head>', '<link rel="stylesheet" href="/assets/workspace.css"></head>'), { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
const option = (value: string, label: string, current: string) => `<option value="${value}"${current === value ? ' selected' : ''}>${label}</option>`;
const date = (time: number) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' }).format(time) + ' Central';
const businessLabel = (value:string) => value==='confirmed'?'Reservation confirmed':value==='awaiting-deposit'?'Approved — deposit due':value==='preparing-approval'?'Preparing approval':value==='requested'?'Requested':value;
export function listBody(page: Page<InquiryRow>, filter: WorkspaceFilter, path: string): string {
  const params = new URLSearchParams({ archive: filter.archive, kind: filter.kind, q: filter.search });
  if (page.next) { params.set('before', String(page.next.createdAt)); params.set('id', page.next.id); }
  return `<form class="workspace-filter" method="get" action="${path}"><div class="field"><label for="search">Search name, email or reference prefix</label><input id="search" name="q" maxlength="100" value="${e(filter.search)}"></div>
    <div class="field"><label for="archive">Visibility</label><select name="archive" id="archive">${option('active', 'Active inbox', filter.archive)}${option('archived', 'Archived', filter.archive)}${option('all', 'All history', filter.archive)}</select></div>
    <div class="field"><label for="kind">Kind</label><select name="kind" id="kind">${option('', 'All kinds', filter.kind)}${option('fishing', 'Fishing', filter.kind)}${option('electronics', 'Electronics', filter.kind)}${option('recommendation', 'Recommendation', filter.kind)}</select></div><button class="button button-primary">Search requests</button></form>
    <p>Up to 25 records per page, newest first. ${path === '/guide/history' ? 'History is retained. Select exact record IDs for the reviewed export below.' : 'Archived records remain available in History/Exports.'}</p>
    <div class="workspace-list">${page.records.length ? page.records.map(row => `<article><p class="eyebrow">${e(row.kind)} · ${row.archived ? 'ARCHIVED' : 'ACTIVE'}</p><h2><a href="${recordPath(row.id)}">${e(row.reference)} — ${e(row.name)}</a></h2><p>${e(row.email)} · ${e(row.phone ?? 'No callback supplied')}</p><p>Received ${e(date(row.received_at))} · State: ${e(businessLabel(row.business_state))}</p><p class="workspace-copy">Customer notes: ${e(row.notes || 'None')}</p><p class="workspace-copy">Staff follow-up: ${e(row.follow_up || 'None')}</p><a href="${recordPath(row.id)}">View details and immutable quotes</a></article>`).join('') : '<p class="guide-empty">No requests match these filters.</p>'}</div>
    ${page.next ? `<p><a class="button button-secondary" href="${path}?${e(params.toString())}">Next 25 records</a></p>` : '<p>End of results.</p>'}`;
}
export function detailBody(row: InquiryRow, quotes: Page<QuoteRow>, linked: InquiryRow[], csrf: string, fields: Record<string, string> = {}, error = '', notice = ''): string {
  const hidden = (action: string) => `<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="version" value="${e(fields.version ?? String(row.version))}"><input type="hidden" name="operation" value="${crypto.randomUUID()}"><input type="hidden" name="action" value="${action}">`;
  const quoteParams = new URLSearchParams(); if (quotes.next) { quoteParams.set('before', String(quotes.next.createdAt)); quoteParams.set('id', quotes.next.id); }
  return `<p><a href="/guide/requests">Requests</a> · <a href="/guide/history">History/Exports</a></p>${error ? `<div class="workspace-error" role="alert"><h2>Save needs review</h2><p>${e(error)}</p><p>Your entered values remain below. Current version: ${row.version}. Copy your draft before <a href="${recordPath(row.id)}">reloading the current record</a>.</p></div>` : ''}${notice ? `<p role="status">${e(notice)}</p>` : ''}
    <h2>${e(row.name)}</h2><dl class="workspace-details"><dt>Reference</dt><dd>${e(row.reference)}</dd><dt>Kind</dt><dd>${e(row.kind)}</dd><dt>Contact</dt><dd>${e(row.email)}<br>${e(row.phone ?? 'No callback supplied')}</dd><dt>Received</dt><dd>${e(date(row.received_at))}</dd><dt>Business state</dt><dd>${e(businessLabel(row.business_state))}</dd><dt>Visibility</dt><dd>${row.archived ? 'Archived' : 'Active inbox'}</dd><dt>Customer notes</dt><dd class="workspace-copy">${e(row.notes || 'None')}</dd><dt>Current staff follow-up</dt><dd class="workspace-copy">${e(row.follow_up || 'None')}</dd></dl>
    <h2>Original submitted details</h2>${readableDetails(row.details_json)}
    <h2>Linked records</h2>${row.source_recommendation_id ? `<p>Original recommendation: <a href="${recordPath(row.source_recommendation_id)}">${e(row.source_recommendation_id)}</a></p>` : '<p>No source recommendation.</p>'}${linked.map(item => `<p><a href="${recordPath(item.id)}">${e(item.reference)} — ${e(item.kind)}</a> (${item.archived ? 'archived' : 'active'})</p>`).join('')}${linked.length === 26 ? '<p>More linked records may exist; search by contact in History.</p>' : ''}
    <h2>Immutable quote snapshots</h2>${quotes.records.length ? quotes.records.map(quote => `<article class="workspace-quote"><h3>${e(quote.stage)} quote · revision ${quote.revision}</h3><p>Base ${money(quote.base_cents)} + additional anglers ${money(quote.surcharge_cents)} = ${money(quote.total_cents)}. ${parsedObject(row.details_json)?.origin==='phone'?`Standard online schedule only: ${money(quote.deposit_cents)} deposit / ${money(quote.balance_cents)} after deposit. Quoted amounts do not prove payment. See Payment and balance for the actual arrangement, credited deposits and recorded direct collections.`:`Deposit ${money(quote.deposit_cents)}; balance ${money(quote.balance_cents)}.`}</p><p>Price version ${e(quote.price_version_id)} · ${e(date(quote.created_at))}</p><details><summary>Full original quote snapshot</summary>${readableQuote(quote)}</details></article>`).join('') : '<p>No quote. Recommendations need complete booking details and Tyson review before quoting or approval.</p>'}${quotes.next ? `<p><a href="${recordPath(row.id)}?${e(quoteParams.toString())}">Earlier quote snapshots</a></p>` : ''}
    <h2>Staff follow-up</h2><form method="post" action="${recordPath(row.id)}">${hidden('follow-up')}<div class="field"><label for="follow-up">Follow-up notes (maximum 2,000 characters)</label><textarea id="follow-up" name="value" maxlength="2000" rows="5">${e(fields.action === 'follow-up' ? fields.value ?? '' : row.follow_up)}</textarea></div><button class="button button-primary">Save follow-up</button></form>
    <h2>Inbox visibility</h2><p>Archive preserves the record, linked recommendations, quote history, calendar allocations and payment state.</p><form method="post" action="${recordPath(row.id)}">${hidden(fields.action === 'archive' || fields.action === 'unarchive' ? fields.action : row.archived ? 'unarchive' : 'archive')}<button class="button button-secondary">${(fields.action === 'archive' || !fields.action && !row.archived) ? 'Archive request' : fields.action === 'unarchive' || row.archived ? 'Unarchive request' : 'Archive request'}</button></form>`;
}
const valueLabels: Record<string, string> = { 'lake-athens': 'Lake Athens', 'purtis-creek': 'Purtis Creek State Park Lake', 'cedar-creek': 'Cedar Creek', 'athens-area': 'Athens area', discussion: 'Discuss destination with Tyson', bass: 'Bass', crappie: 'Crappie', 'white-bass-hybrids': 'White bass / hybrids', 'half-day': 'Half day', 'full-day': 'Full day', provided: 'Guide-provided gear', personal: 'Personal equipment requested — needs Tyson review', 'not-applicable': 'Not applicable', other: 'Other East Texas lake / town' };
function object(value: unknown): Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function parsedObject(raw: string): Record<string, unknown> | null { try { const parsed: unknown = JSON.parse(raw); return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? object(parsed) : null; } catch { return null; } }
const shown = (value: unknown) => typeof value === 'string' ? valueLabels[value] ?? value : typeof value === 'number' ? String(value) : '';
export function readableDetails(raw: string): string {
  const details = parsedObject(raw); if (!details) return '<p>Submitted details could not be displayed. The original record is retained; contact the customer to review arrangements.</p>';
  const selection = object(details.selection);
  const items: [string, unknown][] = [['Recommended lake', details.water], ['Lake / nearby town', details.otherWater], ['Experience', selection.species], ['Lake', selection.lake], ['Package', selection.duration], ['Anglers', selection.partySize], ['Meeting area', selection.location], ['Preferred date', details.preferredDate], ['Gear arrangement', details.equipment], ['Personal equipment details', details.equipmentNotes], ['Boat, electronics and appointment details', details.appointmentNotes]];
  const seasonal = object(details.seasonalReadiness);
  if (typeof seasonal.version === 'string') items.push(['Original seasonal version', seasonal.version]);
  if (Array.isArray(seasonal.windows)) for (const [index, rawWindow] of seasonal.windows.slice(0, 3).entries()) {
    const window = object(rawWindow); const prefix = `Original season ${index + 1}`;
    items.push([`${prefix} lake`, window.lake], [`${prefix} first eligible date`, window.startsOn], [`${prefix} last eligible date`, window.endsOn], [`${prefix} approach`, window.approach], [`${prefix} equipment`, window.equipment]);
  }
  const populated = items.filter(([, value]) => shown(value));
  return populated.length ? `<dl class="workspace-details">${populated.map(([label, value]) => `<dt>${label}</dt><dd class="workspace-copy">${e(shown(value))}</dd>`).join('')}</dl>` : '<p>No additional submitted arrangements are recorded.</p>';
}
function readableQuote(quote: QuoteRow): string {
  const snapshot = parsedObject(quote.snapshot_json); if (!snapshot) return '<p>Additional snapshot details could not be displayed. The immutable monetary breakdown above is retained.</p>';
  const breakdown = object(snapshot.breakdown); const price = object(breakdown.priceVersion); const rates = object(price.rates); const base = object(rates.base);
  const original = object(snapshot.originalRequest);
  return readableDetails(JSON.stringify({ selection: breakdown.selection, preferredDate: snapshot.preferredDate ?? snapshot.approvedDate }))
    + `<p>Quote reference: ${e(quote.id)}${original.requestId ? ` · Original request: ${e(shown(original.requestId))}` : ''}.</p><p>Original price schedule:</p><dl class="workspace-details">${Object.entries({ 'Bass half day': base.bassHalf, 'Bass full day': base.bassFull, 'Crappie half day': base.crappieHalf, 'Crappie full day': base.crappieFull, 'White bass / hybrids half day': base.hybridsHalf, 'Electronics': base.electronics, 'One extra angler': rates.extraOne, 'Two extra anglers': rates.extraTwo }).filter(([, value]) => typeof value === 'number').map(([label, value]) => `<dt>${label}</dt><dd>${money(Number(value))}</dd>`).join('')}</dl>`;
}
