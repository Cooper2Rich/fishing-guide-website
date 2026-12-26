import type { RuntimeEnv } from './env.ts';
import type { StaffActor } from './staff-auth.ts';
import type { InquiryRow, QuoteRow } from './storage/records.ts';
import type { Page } from './storage/repositories.ts';
import type { WorkspaceFilter, WorkspaceNavigation } from './workspace-store.ts';
import { formatUsd as money } from './domain/money.ts';

export const escapeWorkspace = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const e = escapeWorkspace;
export const recordPath = (id: string) => `/guide/requests/${encodeURIComponent(id)}`;
const bookingLinks = [['/guide/requests', 'Requests'], ['/guide/calendar', 'Calendar'], ['/guide/phone', 'Phone booking']] as const;
const websiteLinks = [['/guide/trips', 'Trips offered'], ['/guide/photos', 'Photos'], ['/guide/testimonials', 'Testimonials'], ['/guide/featured', 'Featured merchandise']] as const;
const recordLinks = [['/guide/history', 'History and exports'], ['/guide/status', 'Service status'], ['/guide/backups', 'Backups and recovery']] as const;
type Area = readonly [string, string];
const currentArea = (href: string, path: string) => path === href || path.startsWith(href + '/') || href === '/guide/history' && path === '/guide/exports'
  || href === '/guide/trips' && ['/guide/prices','/guide/services'].includes(path);
const areaLink = ([href, label]: Area, path: string, suffix = '') => `<a href="${href}"${currentArea(href, path) ? ' aria-current="page"' : ''}>${label}${suffix}</a>`;
function areaGroup(label: string, links: readonly Area[], path: string, open: boolean, suffix = ''): string {
  const current = links.find(([href]) => currentArea(href, path));
  const render = (area: Area) => areaLink(area, path, area[0] === '/guide/requests' ? suffix : '');
  return `<div class="workspace-group"><details ${open ? 'open' : ''}><summary>${label}</summary>${links.map(render).join('')}</details>${current ? `<div class="workspace-collapsed-current">${render(current)}</div>` : ''}</div>`;
}
const providers = [['SQUARE_DASHBOARD_URL', 'Square'], ['PRINTFUL_DASHBOARD_URL', 'Printful'], ['STRIPE_DASHBOARD_URL', 'Stripe']] as const;
export function configuredDashboards(env: RuntimeEnv): string {
  return providers.map(([key, label]) => {
    const raw = env[key]; if (!raw) return '';
    try { const url = new URL(raw); if (url.protocol !== 'https:' || url.username || url.password) return '';
      return `<a href="${e(url.href)}" rel="noreferrer">${label} dashboard</a>`;
    } catch { return ''; }
  }).join('');
}
function customerGroup(nav: WorkspaceNavigation | null, path: string): string {
  if (!nav) return '<div class="workspace-group"><details open><summary>Customers</summary><p>Customer list is unavailable.</p></details></div>';
  const customers = nav.customers.map(row => {
    const link = recordPath(row.id);
    const active = path === link || path.startsWith(link + '/');
    const name = e(row.name || row.reference);
    return `<a href="${link}"${active ? ' aria-current="page"' : ''}>${row.needs_follow_up ? `<strong>${name}</strong><span class="workspace-sr-only"> needs follow-up</span>` : name}</a>`;
  });
  const current = customers.find(link => link.includes(' aria-current="page"'));
  return `<div class="workspace-group"><details${current ? ' open' : ''}><summary>Customers</summary>${customers.join('') || '<p>No active customer records.</p>'}${nav.more ? '<a href="/guide/requests?archive=active">All active requests</a>' : ''}</details>${current ? `<div class="workspace-collapsed-current">${current}</div>` : ''}</div>`;
}

export function workspacePage(title: string, body: string, actor: StaffActor, env: RuntimeEnv, path: string, status = 200, navigation: WorkspaceNavigation | null = null): Response {
  const dashboards = configuredDashboards(env);
  const home = path === '/guide' && status === 200;
  const count = navigation ? `<span class="workspace-count" aria-hidden="true">${navigation.total}</span><span class="workspace-sr-only"> ${navigation.total} need follow-up</span>` : '';
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${e(title)} | Tyson Rich Outdoors</title><link rel="icon" href="/assets/tyson-rich-outdoors-logo.png">
    ${['site', 'brand', 'merch', 'workspace'].map(style => `<link rel="stylesheet" href="/assets/${style}.css">`).join('')}<script src="/assets/workspace.js" defer></script></head>
    <body><div class="workspace workspace-shell${home ? ' workspace-home' : ''}">
    <a class="skip-link" href="${home ? '#workspace-areas' : '#main'}">Skip to ${home ? 'workspace areas' : 'main content'}</a>
    <aside class="workspace-sidebar" aria-label="Guide workspace"><details class="workspace-account"><summary>Tyson Rich Outdoors</summary>
    <a href="/">View website</a><a href="/guide/login?recent=1">Sign in again</a><form method="post" action="/guide/logout"><input type="hidden" name="csrf" value="${e(actor.csrf)}"><button type="submit">Sign out</button></form></details>
    <a href="/guide/requests?archive=all#search" id="workspace-jump-link">Jump to <kbd>Ctrl / ⌘ K</kbd></a>
    <nav id="workspace-areas" class="workspace-nav" aria-label="Workspace areas" tabindex="-1">
    ${areaGroup('Bookings', bookingLinks, path, true, count)}${customerGroup(navigation, path)}${areaGroup('Website', websiteLinks, path, true)}${areaGroup(navigation?.recordsAttention ? 'Records · Needs attention' : 'Records', recordLinks, path, false)}
    ${dashboards ? `<div class="workspace-group"><details><summary>Dashboards</summary>${dashboards}</details></div>` : ''}</nav>
    <p class="workspace-identity">Signed in as <strong>${actor.role === 'tyson' ? 'Tyson' : 'Cooper'}</strong></p></aside>
    <main class="workspace-main" id="main" tabindex="-1"><a href="/guide" class="workspace-back">← Workspace areas</a><h1>${e(title)}</h1>${body}</main>
    <dialog id="workspace-jump" aria-labelledby="workspace-jump-title"><form method="dialog"><button>Close</button></form><h2 id="workspace-jump-title">Jump to</h2>
    <form method="get" action="/guide/requests"><label for="workspace-jump-query">Area, customer name, email or reference</label>
    <input type="search" id="workspace-jump-query" name="q" maxlength="100" autocomplete="off"><button class="button button-secondary" name="archive" value="all">Search all requests</button></form>
    <ul id="workspace-jump-areas">${[...bookingLinks, ...websiteLinks, ...recordLinks].map(area => `<li>${areaLink(area, '')}</li>`).join('')}</ul>
    <p id="workspace-jump-status" role="status"></p><ul id="workspace-jump-results" aria-label="Matching customers"></ul></dialog>
    </div></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' } });
}
const option = (value: string, label: string, current: string) => `<option value="${value}"${current === value ? ' selected' : ''}>${label}</option>`;
const date = (time: number) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' }).format(time) + ' Central';
const businessLabel = (value:string) => value==='confirmed'?'Reservation confirmed':value==='awaiting-deposit'?'Approved — deposit due':value==='preparing-approval'?'Preparing approval':value==='requested'?'Requested':value;
export function workspaceTabs(label: string, tabs: readonly { href: string; name: string; current: boolean }[]): string {
  return `<nav class="workspace-tabs" aria-label="${e(label)}">${tabs.map(tab => `<a href="${e(tab.href)}"${tab.current ? ' aria-current="page"' : ''}>${e(tab.name)}</a>`).join('')}</nav>`;
}

function requestRow(row: InquiryRow): string {
  const details = parsedObject(row.details_json) ?? {};
  const selection = object(details.selection);
  const trip = shown(selection.tripName ?? selection.species) || ({
    fishing: 'Fishing request', electronics: 'Electronics set-up', recommendation: 'Lake recommendation',
  }[row.kind]);
  const lake = shown(selection.lakeName ?? selection.lake ?? details.water ?? selection.meetingArea ?? selection.location);
  const note = row.notes.length > 140 ? row.notes.slice(0, 140) + '…' : row.notes;
  return `<li><a class="workspace-request" href="${recordPath(row.id)}"><strong>${e(row.name || row.reference)}</strong><span>${e(businessLabel(row.business_state))}</span><span>${e(trip)} · ${e(lake || 'Lake not specified')}</span>
    <span>Preferred: ${e(shown(details.preferredDate) || 'Not specified')}</span><span>Received: ${e(date(row.received_at))}</span><span class="workspace-request-note">${e(note || 'No customer note')}</span></a></li>`;
}

export function listBody(page: Page<InquiryRow>, filter: WorkspaceFilter, path: string, followUpCount: number | undefined = undefined): string {
  const params = new URLSearchParams({ archive: filter.archive, kind: filter.kind, q: filter.search });
  const inbox = path === '/guide/requests';
  const tabs = [
    { archive: 'follow-up', name: 'Needs follow-up' + (followUpCount === undefined ? '' : ` (${followUpCount})`) },
    { archive: 'active', name: 'All active' }, { archive: 'archived', name: 'Archived' },
  ].map(item => ({ href: `${path}?${new URLSearchParams({ kind: filter.kind, q: filter.search, archive: item.archive })}`, name: item.name, current: filter.archive === item.archive }));
  if (page.next) { params.set('before', String(page.next.createdAt)); params.set('id', page.next.id); }
  const empty = filter.search || filter.kind ? 'No matches.' : filter.archive === 'follow-up' ? 'Everyone has been followed up.' : 'No requests in this list.';
  return `${inbox ? workspaceTabs('Request lists', tabs) : ''}${inbox && filter.archive === 'all' ? '<p>This saved filter includes active and archived requests.</p>' : ''}<form class="workspace-filter" method="get" action="${path}"><div class="field"><label for="search">Search name, email or reference prefix</label><input id="search" name="q" maxlength="100" value="${e(filter.search)}"></div>
    ${inbox ? `<input type="hidden" name="archive" value="${filter.archive}">` : `<div class="field"><label for="archive">Visibility</label><select name="archive" id="archive">${option('active', 'Active inbox', filter.archive)}${option('archived', 'Archived', filter.archive)}${option('all', 'All history', filter.archive)}</select></div>`}
    <div class="field"><label for="kind">Kind</label><select name="kind" id="kind">${option('', 'All kinds', filter.kind)}${option('fishing', 'Fishing', filter.kind)}${option('electronics', 'Electronics', filter.kind)}${option('recommendation', 'Recommendation', filter.kind)}</select></div><button class="button button-primary">Search requests</button></form>
    ${page.records.length ? `<ul class="workspace-requests">${page.records.map(requestRow).join('')}</ul>` : `<p class="guide-empty">${empty}</p>`}
    ${page.next ? `<p><a class="button button-secondary" href="${path}?${e(params.toString())}">Next 25 records</a></p>` : ''}`;
}
type EditFields = Record<string, string>;
const editHidden = (row: InquiryRow, csrf: string, fields: EditFields, action: string) =>
  `<input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="version" value="${e(fields.version ?? String(row.version))}"><input type="hidden" name="operation" value="${e(fields.operation ?? crypto.randomUUID())}"><input type="hidden" name="action" value="${action}">`;

export type RecordTab = 'trip' | 'payment' | 'changes' | 'manage';
export const recordTabPath = (id: string, tab: RecordTab) => recordPath(id) + ({ trip: '', payment: '?tab=payment', changes: '/changes', manage: '?tab=manage' }[tab]);
export function recordTabs(row: InquiryRow, current: RecordTab, attention: ReadonlySet<RecordTab>): string {
  const phone = row.phone?.trim();
  const number = phone?.replace(/[^+0-9]/g, '');
  return `<div class="record-contact"><strong>${e(row.name)}</strong>${phone && number ? ` · <a href="tel:${e(number)}">Call ${e(phone)}</a>` : ' · No phone number given'}</div>` +
    workspaceTabs('Customer record', (['trip', 'payment', 'changes', 'manage'] as const).map(tab => ({
      href: recordTabPath(row.id, tab), current: current === tab, name: tab[0]!.toUpperCase() + tab.slice(1) + (attention.has(tab) ? ' · Needs attention' : ''),
    })));
}
function editError(row: InquiryRow, error: string, tab: RecordTab): string {
  return error ? `<div class="workspace-error" role="alert"><h2>Save needs review</h2><p>${e(error)}</p><p>Your entered values remain below. Current version: ${row.version}. Copy your draft before <a href="${recordTabPath(row.id, tab)}">reloading the current record</a>.</p></div>` : '';
}
export function tripRecordBody(row: InquiryRow, linked: InquiryRow[], csrf: string, fields: EditFields, error: string): string {
  const hidden = (action: string) => editHidden(row, csrf, fields, action);
  return editError(row, error, 'trip') + `
    <dl class="workspace-details"><dt>Reference</dt><dd>${e(row.reference)}</dd><dt>Kind</dt><dd>${e(row.kind)}</dd><dt>Contact</dt><dd>${e(row.email)}<br>${e(row.phone ?? 'No callback supplied')}</dd><dt>Received</dt><dd>${e(date(row.received_at))}</dd><dt>Business state</dt><dd>${e(businessLabel(row.business_state))}</dd><dt>Visibility</dt><dd>${row.archived ? 'Archived' : 'Active inbox'}</dd><dt>Customer notes</dt><dd class="workspace-copy">${e(row.notes || 'None')}</dd><dt>Current staff follow-up</dt><dd class="workspace-copy">${e(row.follow_up || 'None')}</dd></dl>
    <h2>Original submitted details</h2>${readableDetails(row.details_json)}
    <h2>Linked records</h2>${row.source_recommendation_id ? `<p>Original recommendation: <a href="${recordPath(row.source_recommendation_id)}">${e(row.source_recommendation_id)}</a></p>` : '<p>No source recommendation.</p>'}${linked.map(item => `<p><a href="${recordPath(item.id)}">${e(item.reference)} — ${e(item.kind)}</a> (${item.archived ? 'archived' : 'active'})</p>`).join('')}${linked.length === 26 ? '<p>More linked records may exist; search by contact in History.</p>' : ''}
<h2>Staff follow-up</h2><form method="post" action="${recordPath(row.id)}">${hidden('follow-up')}<div class="field"><label for="follow-up">Follow-up notes (maximum 2,000 characters)</label><textarea id="follow-up" name="value" maxlength="2000" rows="5">${e(fields.action === 'follow-up' ? fields.value ?? '' : row.follow_up)}</textarea></div><button class="button button-primary">Save follow-up</button></form>`;
}

export function manageRecordBody(row: InquiryRow, csrf: string, fields: EditFields, error: string): string {
  const hidden = (action: string) => editHidden(row, csrf, fields, action);
  return editError(row, error, 'manage') + `
    <h2>Inbox visibility</h2><p>Archive preserves the record, linked recommendations, quote history, calendar allocations and payment state.</p><form method="post" action="${recordTabPath(row.id, 'manage')}">${hidden(fields.action === 'archive' || fields.action === 'unarchive' ? fields.action : row.archived ? 'unarchive' : 'archive')}<button class="button button-secondary">${(fields.action === 'archive' || !fields.action && !row.archived) ? 'Archive request' : fields.action === 'unarchive' || row.archived ? 'Unarchive request' : 'Archive request'}</button></form>`;
}

export function quoteRecordBody(row: InquiryRow, quotes: Page<QuoteRow>): string {
  const quoteParams = new URLSearchParams({ tab: 'payment' }); if (quotes.next) { quoteParams.set('before', String(quotes.next.createdAt)); quoteParams.set('id', quotes.next.id); }
  return `<h2>Immutable quote snapshots</h2>${quotes.records.length ? quotes.records.map(quote => `<article class="workspace-quote"><h3>${e(quote.stage)} quote · revision ${quote.revision}</h3><p>Base ${money(quote.base_cents)} + additional anglers ${money(quote.surcharge_cents)} = ${money(quote.total_cents)}. ${parsedObject(row.details_json)?.origin==='phone'?`Standard online schedule only: ${money(quote.deposit_cents)} deposit / ${money(quote.balance_cents)} after deposit. Quoted amounts do not prove payment. See Payment and balance for the actual arrangement, credited deposits and recorded direct collections.`:`Deposit ${money(quote.deposit_cents)}; balance ${money(quote.balance_cents)}.`}</p><p>Price version ${e(quote.price_version_id)} · ${e(date(quote.created_at))}</p><details><summary>Full original quote snapshot</summary>${readableQuote(quote)}</details></article>`).join('') : '<p>No quote. Recommendations need complete booking details and Tyson review before quoting or approval.</p>'}${quotes.next ? `<p><a href="${recordPath(row.id)}?${e(quoteParams.toString())}">Earlier quote snapshots</a></p>` : ''}`;
}
const valueLabels: Record<string, string> = { 'lake-athens': 'Lake Athens', 'purtis-creek': 'Purtis Creek State Park Lake', 'cedar-creek': 'Cedar Creek', 'athens-area': 'Athens area', discussion: 'Discuss destination with Tyson', bass: 'Bass', crappie: 'Crappie', 'white-bass-hybrids': 'White bass / hybrids', 'half-day': 'Half day', 'full-day': 'Full day', provided: 'Guide-provided gear', personal: 'Personal equipment requested — needs Tyson review', 'not-applicable': 'Not applicable', other: 'Other East Texas lake / town' };
function object(value: unknown): Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function parsedObject(raw: string): Record<string, unknown> | null { try { const parsed: unknown = JSON.parse(raw); return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? object(parsed) : null; } catch { return null; } }
const shown = (value: unknown) => typeof value === 'string' ? valueLabels[value] ?? value : typeof value === 'number' ? String(value) : '';
export function readableDetails(raw: string): string {
  const details = parsedObject(raw); if (!details) return '<p>Submitted details could not be displayed. The original record is retained; contact the customer to review arrangements.</p>';
  const selection = object(details.selection);
  const items: [string, unknown][] = [['Recommended lake', details.water], ['Lake / nearby town', details.otherWater], ['Experience', selection.tripName ?? selection.species], ['Lake', selection.lakeName ?? selection.lake], ['Package', selection.duration], ['Anglers', selection.partySize], ['Meeting area', selection.meetingArea ?? selection.location], ['Preferred date', details.preferredDate], ['Gear arrangement', details.equipment], ['Personal equipment details', details.equipmentNotes], ['Boat, electronics and appointment details', details.appointmentNotes]];
  const seasonal = object(details.seasonalReadiness);
  if (typeof seasonal.version === 'string') items.push(['Original seasonal version', seasonal.version]);
  if (Array.isArray(seasonal.windows)) for (const [index, rawWindow] of seasonal.windows.slice(0, 60).entries()) {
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
  const offer = object(breakdown.tripOffering);
  if (offer.id) {
    return readableDetails(JSON.stringify({ selection: breakdown.selection, preferredDate: snapshot.preferredDate ?? snapshot.approvedDate,
      seasonalReadiness: offer.season || offer.seasons ? { version: String(offer.version), windows: offer.seasons ?? [offer.season] } : undefined }))
      + `<p>Quote reference: ${e(quote.id)}. Trip offering version ${e(shown(offer.version))}.</p>`;
  }
  return readableDetails(JSON.stringify({ selection: breakdown.selection, preferredDate: snapshot.preferredDate ?? snapshot.approvedDate }))
    + `<p>Quote reference: ${e(quote.id)}${original.requestId ? ` · Original request: ${e(shown(original.requestId))}` : ''}.</p><p>Original price schedule:</p><dl class="workspace-details">${Object.entries({ 'Bass half day': base.bassHalf, 'Bass full day': base.bassFull, 'Crappie half day': base.crappieHalf, 'Crappie full day': base.crappieFull, 'White bass / hybrids half day': base.hybridsHalf, 'Electronics': base.electronics, 'One extra angler': rates.extraOne, 'Two extra anglers': rates.extraTwo }).filter(([, value]) => typeof value === 'number').map(([label, value]) => `<dt>${label}</dt><dd>${money(Number(value))}</dd>`).join('')}</dl>`;
}
