import type { CalendarRange, CalendarRow } from './calendar-store.ts';
import { calendarDisplay, chicagoInput, chicagoOffset } from './calendar-time.ts';
import { escapeWorkspace as e, recordPath } from './workspace-view.ts';

export const calendarPath = (id: string) => '/guide/calendar/' + encodeURIComponent(id);
const option = (value: string, label: string, current: string) => `<option value="${value}"${value === current ? ' selected' : ''}>${label}</option>`;
const interval = (row: CalendarRow) => `${e(calendarDisplay(row.start_at))} → ${e(calendarDisplay(row.end_at))}`;
const status = (row: CalendarRow, now: number) => row.state === 'active' && row.expires_at !== null && row.expires_at <= now ? 'Needs reconciliation — elapsed, still protected' : row.state;
function errorBody(error: string): string { return error ? `<div class="workspace-error" role="alert"><h2>Save needs review</h2><p>${e(error)}</p><p>Your entered draft remains below. Copy it before reloading current values.</p></div>` : ''; }
export function blockForm(csrf: string, row: CalendarRow | null, fields: Record<string, string> = {}, error = ''): string {
  const value = (name: string, fallback = '') => e(fields[name] ?? fallback);
  const purpose = fields.purpose ?? row?.block_purpose ?? (row?.kind === 'buffer' ? 'buffer' : 'travel');
  const offset = (name: string, time: number | undefined) => {
    const current = fields[name] ?? (time !== undefined ? chicagoOffset(time) : '');
    return `<select name="${name}" id="${name}">${option('', 'Automatic for unique times', current)}${option('-05:00', 'CDT · UTC−05:00', current)}${option('-06:00', 'CST · UTC−06:00', current)}</select>`;
  };
  return `${errorBody(error)}<form method="post" action="${row ? calendarPath(row.id) : '/guide/calendar'}">
    <input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="operation" value="${value('operation', crypto.randomUUID())}"><input type="hidden" name="version" value="${value('version', String(row?.version ?? 1))}">
    <div class="field"><label for="purpose">Block purpose</label><select id="purpose" name="purpose">${option('travel', 'Travel', purpose)}${option('preparation', 'Preparation', purpose)}${option('time-off', 'Time off', purpose)}${option('buffer', 'Buffer', purpose)}</select></div>
    <div class="field"><label for="label">Block label (required, maximum 100 characters)</label><input id="label" name="label" required maxlength="100" value="${value('label', row?.label ?? '')}"></div>
    <p>All entered times are America/Chicago. Set the actual interval; no package has preset hours. Start is included and end is excluded. A buffer needs its own block. During the fall clock change, choose the intended offset for each repeated time.</p>
    <div class="calendar-times"><div class="field"><label for="start">Actual start · Chicago</label><input type="datetime-local" id="start" name="start" required value="${value('start', row ? chicagoInput(row.start_at) : '')}"></div><div class="field"><label for="startOffset">Start UTC offset</label>${offset('startOffset', row?.start_at)}</div>
    <div class="field"><label for="end">Actual end · Chicago</label><input type="datetime-local" id="end" name="end" required value="${value('end', row ? chicagoInput(row.end_at) : '')}"></div><div class="field"><label for="endOffset">End UTC offset</label>${offset('endOffset', row?.end_at)}</div></div>
    <div class="field"><label for="notes">Staff notes (maximum 2,000 characters)</label><textarea id="notes" name="notes" rows="4" maxlength="2000">${value('notes', row?.notes ?? '')}</textarea></div>
    <button class="button button-primary" name="action" value="${row ? 'edit' : 'create'}">${row ? 'Save block changes' : 'Create calendar block'}</button>
    ${row ? '<button class="button button-secondary" name="action" value="release">Release this block</button>' : ''}</form>`;
}
export function calendarBody(range: CalendarRange, list: { records: CalendarRow[]; more: boolean }, csrf: string, now: number, fields: Record<string, string> = {}, error = ''): string {
  const last = list.records.at(-1); const next = new URLSearchParams({ from: range.from, to: range.to });
  if (last) { next.set('after', String(last.start_at)); next.set('id', last.id); }
  return `<p>Tyson’s service calendar · America/Chicago. Both administrators can maintain unavailability blocks. Only Tyson can approve new or replacement booking slots; approval and phone-booking workflows are not available here. Initial requests reserve no time.</p>
    <form class="workspace-filter" method="get" action="/guide/calendar"><div class="field"><label for="from">From date (included)</label><input id="from" name="from" type="date" required value="${range.from}"></div><div class="field"><label for="to">To date (excluded, up to 31 days)</label><input id="to" name="to" type="date" required value="${range.to}"></div><button class="button button-primary">Show calendar range</button></form>
    <h2>Scheduled intervals</h2><p>Up to 100 intervals per page, including released history and archived reservations. Active elapsed holds remain protected until their provider outcome is reconciled.</p>
    <div class="workspace-list">${list.records.length ? list.records.map(row => `<article><h3><a href="${calendarPath(row.id)}">${e(row.label || row.reference || row.kind)}</a></h3><p>${interval(row)}</p><p>${e(row.block_purpose ?? row.kind)}${row.mode === 'phone' ? ' · Phone / manual booking' : ''} · ${e(status(row, now))}${row.archived ? ' · Archived booking — capacity retained' : ''}</p></article>`).join('') : '<p>No allocated intervals in this range. Requested trips do not appear until capacity is allocated.</p>'}</div>${list.more ? `<p><a href="/guide/calendar?${e(next.toString())}">Next 100 intervals</a></p>` : '<p>End of range results.</p>'}
    <h2>Create an unavailability block</h2>${blockForm(csrf, null, fields, error)}`;
}
export function calendarDetail(row: CalendarRow, csrf: string, now: number, fields: Record<string, string> = {}, error = ''): string {
  const editable = ['block', 'buffer'].includes(row.kind) && row.inquiry_id === null && row.approval_id === null && row.state === 'active';
  const retained = error && Object.keys(fields).length ? `<h2>Your submitted draft</h2><p>The interval is protected or released, so this draft cannot be saved here. Copy it before reviewing current values.</p><dl class="workspace-details">${[['label', 'Block label'], ['purpose', 'Purpose'], ['start', 'Start · Chicago'], ['startOffset', 'Start offset'], ['end', 'End · Chicago'], ['endOffset', 'End offset'], ['notes', 'Staff notes'], ['version', 'Submitted version']].map(([name, label]) => `<dt>${label}</dt><dd class="workspace-copy">${e(fields[name!] ?? '')}</dd>`).join('')}</dl>` : '';
  return `<p><a href="/guide/calendar?from=${chicagoInput(row.start_at).slice(0, 10)}&amp;to=${new Date(Date.parse(chicagoInput(row.start_at).slice(0, 10) + 'T00:00Z') + 86400000).toISOString().slice(0, 10)}">Return to calendar range</a></p>
    <dl class="workspace-details"><dt>Interval</dt><dd>${interval(row)}</dd><dt>Type</dt><dd>${e(row.block_purpose ?? row.kind)}${row.mode === 'phone' ? ' · Phone / manual booking' : ''}</dd><dt>State</dt><dd>${e(status(row, now))}</dd><dt>Version</dt><dd>${row.version}</dd><dt>Record</dt><dd>${row.inquiry_id ? `<a href="${recordPath(row.inquiry_id)}">${e(row.reference ?? row.inquiry_id)}</a>${row.archived ? ' · Archived; reservation protected' : ''}` : 'Unavailability block'}</dd><dt>Expiry</dt><dd>${row.expires_at === null ? 'None' : e(calendarDisplay(row.expires_at))}</dd><dt>Staff notes</dt><dd class="workspace-copy">${e(row.notes || 'None')}</dd></dl>
    ${editable ? `<h2>Edit or release block</h2><p>Saving uses version ${row.version}; an intervening edit requires review. Releasing preserves interval history.</p>${blockForm(csrf, row, fields, error)}` : `${errorBody(error)}${retained}<p>This interval cannot be edited or released with a block form. Booking changes need Tyson’s approval workflow; elapsed holds need provider reconciliation. No financial or booking state is changed here.</p>`}`;
}
