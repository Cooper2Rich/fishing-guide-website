import type { CalendarRange, CalendarRow } from './calendar-store.ts';
import { shiftMonth } from './calendar-store.ts';
import { calendarDate, calendarDisplay, chicagoDay, chicagoInput, chicagoOffset } from './calendar-time.ts';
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
const intervalName = (row: CalendarRow) => row.label || [row.customer_name || row.reference,row.trip_name].filter(Boolean).join(' · ') || 'Unassigned interval';
const intervalType = (row: CalendarRow) => row.state !== 'active' ? 'Released or historical' :
  row.kind === 'reservation' ? 'Confirmed trip' : ['block','buffer'].includes(row.kind) ? 'Blocked time' : 'Hold';
const daysOfWeek = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const dayMillis = 86400000;
function monthGrid(range: CalendarRange, rows: CalendarRow[], now: number): string {
  const first = calendarDate(range.from);
  const stop = Date.parse(range.to + 'T00:00Z');
  const gridStart = first - new Date(first).getUTCDay() * dayMillis;
  const weeks: string[] = [];
  const entries = rows.map(row => ({ row, first: chicagoDay(row.start_at), last: chicagoDay(row.end_at - 1) }));
  const today = chicagoDay(now);
  for (let week = gridStart; week < stop; week += 7 * dayMillis) {
    const cells = daysOfWeek.map((_, index) => {
      const timestamp = week + index * dayMillis;
      if (timestamp < first || timestamp >= stop) return '<td></td>';
      const day = new Date(timestamp).toISOString().slice(0,10);
      const scheduled = entries.filter(item => item.first <= day && day <= item.last);
      return `<td data-date="${day}"${day === today ? ' aria-current="date"' : ''}><time datetime="${day}">${Number(day.slice(-2))}</time>
        ${scheduled.map(({row}) => `<a href="${calendarPath(row.id)}" class="workspace-calendar-mark" aria-label="${e(intervalType(row) + ': ' + intervalName(row))}"><span aria-hidden="true">${intervalType(row)[0]}</span><span class="workspace-calendar-name">${e(intervalName(row))}</span></a>`).join('')}</td>`;
    });
    weeks.push('<tr>' + cells.join('') + '</tr>');
  }
  const label = new Intl.DateTimeFormat('en-US',{year:'numeric',month:'long',timeZone:'UTC'}).format(first);
  return `<h2>${label}</h2><table class="workspace-month" aria-label="${label} in America/Chicago"><thead><tr>${daysOfWeek.map(name => `<th scope="col" abbr="${name}">${name.slice(0,3)}</th>`).join('')}</tr></thead><tbody>${weeks.join('')}</tbody></table>`;
}
export function calendarBody(range: CalendarRange, list: { records: CalendarRow[]; more: boolean }, csrf: string, now: number, fields: Record<string, string> = {}, error = '', showBlock = false): string {
  const last = list.records.at(-1);
  const next = range.month ? new URLSearchParams({ month: range.month }) : new URLSearchParams({ from: range.from, to: range.to });
  if (last) { next.set('after', String(last.start_at)); next.set('id', last.id); }
  const month = range.month ?? range.from.slice(0,7);
  const prevMonth = shiftMonth(month, -1);
  const nextMonth = shiftMonth(month, 1);
  return `<div class="workspace-actions"><a class="button button-primary" href="/guide/calendar?month=${month}&amp;block=1#block-time">Block time</a></div>
    <p>America/Chicago · Requests do not hold a date.</p>
    <nav class="workspace-tabs" aria-label="Calendar month">${prevMonth >= '2000-01' ? `<a href="/guide/calendar?month=${prevMonth}">Previous month</a>` : ''}
    <a href="/guide/calendar">Today</a>${nextMonth <= '2099-12' ? `<a href="/guide/calendar?month=${nextMonth}">Next month</a>` : ''}</nav>
    ${showBlock || error ? `<section id="block-time"><h2>Block time</h2>${blockForm(csrf, null, fields, error)}</section>` : ''}
    ${range.month ? monthGrid(range, list.records, now) + '<p>C Confirmed trip · H Hold · B Blocked time · R Released or historical</p>' : `<h2>${range.from} to ${range.to} (end excluded)</h2>`}
    <h2>Scheduled intervals</h2><p>Active elapsed holds remain protected until their provider outcome is reconciled.</p>
    ${list.records.length ? `<ul class="workspace-calendar-list">${list.records.map(row => `<li><a href="${calendarPath(row.id)}">${e(intervalName(row))}</a> · ${e(intervalType(row))} · ${interval(row)}<br>${e(row.block_purpose ?? row.kind)}${row.mode === 'phone' ? ' · Phone / manual booking' : ''} · ${e(status(row, now))}${row.archived ? ' · Archived booking — capacity retained' : ''}</li>`).join('')}</ul>` : '<p>No allocated intervals in this range.</p>'}
    ${list.more ? `<p>This view shows the first 100 intervals on this page. <a href="/guide/calendar?${e(next.toString())}">Next 100 intervals</a></p>` : ''}`;
}
export function calendarDetail(row: CalendarRow, csrf: string, now: number, fields: Record<string, string> = {}, error = ''): string {
  const editable = ['block', 'buffer'].includes(row.kind) && row.inquiry_id === null && row.approval_id === null && row.state === 'active';
  const retained = error && Object.keys(fields).length ? `<h2>Your submitted draft</h2><p>The interval is protected or released, so this draft cannot be saved here. Copy it before reviewing current values.</p><dl class="workspace-details">${[['label', 'Block label'], ['purpose', 'Purpose'], ['start', 'Start · Chicago'], ['startOffset', 'Start offset'], ['end', 'End · Chicago'], ['endOffset', 'End offset'], ['notes', 'Staff notes'], ['version', 'Submitted version']].map(([name, label]) => `<dt>${label}</dt><dd class="workspace-copy">${e(fields[name!] ?? '')}</dd>`).join('')}</dl>` : '';
  return `<p><a href="/guide/calendar?month=${chicagoDay(row.start_at).slice(0,7)}">Return to calendar month</a></p>
    <dl class="workspace-details"><dt>Interval</dt><dd>${interval(row)}</dd><dt>Type</dt><dd>${e(row.block_purpose ?? row.kind)}${row.mode === 'phone' ? ' · Phone / manual booking' : ''}</dd>${row.trip_name ? `<dt>Trip</dt><dd>${e(row.trip_name)}</dd>` : ''}<dt>State</dt><dd>${e(status(row, now))}</dd><dt>Version</dt><dd>${row.version}</dd><dt>Record</dt><dd>${row.inquiry_id ? `<a href="${recordPath(row.inquiry_id)}">${e(row.reference ?? row.inquiry_id)}</a>${row.archived ? ' · Archived; reservation protected' : ''}` : 'Unavailability block'}</dd><dt>Expiry</dt><dd>${row.expires_at === null ? 'None' : e(calendarDisplay(row.expires_at))}</dd><dt>Staff notes</dt><dd class="workspace-copy">${e(row.notes || 'None')}</dd></dl>
    ${editable ? `<h2>Edit or release block</h2><p>Saving uses version ${row.version}; an intervening edit requires review. Releasing preserves interval history.</p>${blockForm(csrf, row, fields, error)}` : `${errorBody(error)}${retained}<p>This interval cannot be edited or released with a block form. Booking changes need Tyson’s approval workflow; elapsed holds need provider reconciliation. No financial or booking state is changed here.</p>`}`;
}
