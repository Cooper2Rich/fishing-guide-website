import type { AtomicDatabase } from './storage/repositories.ts';
import type { StaffActor } from './staff-auth.ts';
import { blockEdit, calendarList, calendarRange, calendarRecord, CalendarConflict, saveBlock } from './calendar-store.ts';
import { calendarBody, calendarDetail, calendarPath } from './calendar-view.ts';

/** Called only after the workspace's requireAdmin/CSRF guard, for every method. */
export async function calendarWorkspace(request: Request, db: AtomicDatabase, actor: StaffActor, now: number, fields: Record<string, string>, page: (title: string, body: string, status?: number) => Response): Promise<Response> {
  const url = new URL(request.url); const detail = /^\/guide\/calendar\/([^/]+)$/.exec(url.pathname);
  if (url.pathname !== '/guide/calendar' && !detail) return page('Calendar unavailable', '<p><a href="/guide/calendar">Calendar</a></p>', 404);
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) return page('Method unavailable', '<p>Use the visible calendar forms.</p>', 405);
  let id = ''; if (detail) { try { id = decodeURIComponent(detail[1]!); } catch { throw new RangeError('Invalid calendar reference.'); } if (!id || id.length > 100) throw new RangeError('Invalid calendar reference.'); }
  let row = detail ? await calendarRecord(db, id) : null;
  if (detail && !row) return page('Calendar interval unavailable', '<p><a href="/guide/calendar">Calendar</a></p>', 404);
  // Read before the mutation. Even a post-write refresh failure retains the form.
  const range = detail ? null : calendarRange(url.searchParams, now);
  let list = range ? await calendarList(db, range) : null;
  let error = ''; let status = 200;
  if (request.method === 'POST') {
    try {
      const edit = blockEdit(fields);
      if (detail ? edit.action === 'create' : edit.action !== 'create') throw new RangeError('Use the matching block form. Booking confirmation is unavailable here.');
      id = detail ? id : edit.operation;
      const result = await saveBlock(db, id, actor.id, edit, now);
      if (result === 'saved') return new Response(null, { status: 303, headers: { Location: calendarPath(id) } });
      status = 409; error = result === 'stale' ? 'The block changed, was released, or is a protected booking. Review current values before saving again.' : 'This operation key was used for a different edit. Reload and review.';
    } catch (failure) {
      status = failure instanceof RangeError ? 400 : failure instanceof CalendarConflict ? 409 : 503;
      error = failure instanceof RangeError || failure instanceof CalendarConflict ? failure.message : 'The save could not be verified. Your draft is preserved; reload and review before retrying.';
    }
    try { if (row) row = await calendarRecord(db, id) ?? row; else if (range) list = await calendarList(db, range); }
    catch { status = 503; error += ' Current intervals could not be refreshed; the last successful read is shown.'; }
  }
  return row ? page(row.label || row.reference || 'Calendar interval', calendarDetail(row, actor.csrf, now, fields, error), status)
    : page('Calendar', calendarBody(range!, list!, actor.csrf, now, fields, error, url.searchParams.get('block') === '1'), status);
}
