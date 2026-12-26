import type { TripCatalog, TripOffering } from './domain/trip-offerings.ts';
import { openTripSeasons } from './domain/trip-offerings.ts';
import { decimalUsd, formatUsd } from './domain/money.ts';
import { photoCropControls } from './site-photo-view.ts';
import { tripLakeOptions } from './trip-offerings.ts';
import { escapeWorkspace as e, workspaceTabs } from './workspace-view.ts';

export type LibraryPhoto = { token: string; name: string; alt: string; credit: string };
export const tripsPath = '/guide/trips';
export const editTripPath = (id: string) => tripsPath + '/' + encodeURIComponent(id);
const hidden = (name: string, value: string | number) => `<input type="hidden" name="${name}" value="${e(String(value))}">`;
const versionInputs = (trip: Pick<TripOffering,'version'>, catalog: TripCatalog, csrf: string, fields: Record<string,string> = {}) =>
  hidden('csrf',csrf) + hidden('operation',fields.operation ?? crypto.randomUUID()) + hidden('version',fields.version ?? trip.version)
  + hidden('catalogVersion',fields.catalogVersion ?? catalog.version);
const price = (value: number | null) => value === null ? '' : decimalUsd(value);
const reviewVersion = (trip: TripOffering, catalog: TripCatalog) => `${trip.version}:${catalog.version}`;
const reviewInput = (trip: TripOffering, catalog: TripCatalog) => hidden('reviewVersion',reviewVersion(trip,catalog)) +
  `<label><input type="checkbox" name="reviewed" value="${reviewVersion(trip,catalog)}" required> I reviewed these saved values. Apply my draft to this version.</label>`;
export const privateTripPhoto = (id: string, version: number, key: string) => editTripPath(id) + '/photo/' + version + '/' + encodeURIComponent(key);

const seasonLabel = (trip: TripOffering) => trip.kind === 'electronics' || trip.seasonMode === 'year-round' ? 'Year-round' :
  openTripSeasons(trip).length ? 'Seasonal' : 'Season dates not set for booking';

function transition(trip: TripOffering, catalog: TripCatalog, csrf: string, action: 'publish' | 'unpublish' | 'remove'): string {
  const label = action === 'publish' ? 'Publish' : action === 'unpublish' ? 'Unpublish' : 'Remove trip';
  return `<form method="post" action="${editTripPath(trip.id)}">${versionInputs(trip,catalog,csrf)}
    ${action === 'remove' ? '<label><input type="checkbox" name="confirm" value="remove" required> Remove this trip from the workspace and website</label>' : ''}
    <button class="button button-secondary" name="action" value="${action}" aria-label="${label} ${e(trip.name || 'Untitled trip')}">${label}</button></form>`;
}
export function tripRemoveBody(trip: TripOffering, catalog: TripCatalog, csrf: string, error = ''): string {
  return `${error ? `<p role="alert">${e(error)}</p>` : ''}<h2>Remove ${e(trip.name || 'this trip')}</h2>
    <p>Unpublish it to keep it available for editing later. Removal takes it off the website and out of both lists. Saved requests, quotes, photos and history are retained.</p>
    ${trip.state === 'published' ? transition(trip,catalog,csrf,'unpublish') : ''}${transition(trip,catalog,csrf,'remove')}<p><a href="${editTripPath(trip.id)}">Cancel</a></p>`;
}

export function tripListBody(catalog: TripCatalog, csrf: string, tab: 'published' | 'unpublished', fields: Record<string,string> = {}, error = ''): string {
  const rows = catalog.offerings.filter(trip => tab === 'published' ? trip.state === 'published' : trip.state !== 'published');
  const newId = crypto.randomUUID();
  return `<div class="workspace-actions"><a class="button button-primary" href="${editTripPath(newId)}?kind=fishing">Add fishing trip</a><a class="button button-secondary" href="${editTripPath(newId)}?kind=electronics">Add appointment</a></div>
    ${workspaceTabs('Trip lists', [{href:tripsPath+'?tab=published',name:'Published',current:tab==='published'},{href:tripsPath+'?tab=unpublished',name:'Not published',current:tab==='unpublished'}])}
    ${error ? `<p role="alert">${e(error)}</p>` : ''}
    ${rows.length ? `<ul class="workspace-testimonials">${rows.map(trip => `<li>${trip.photo ? `<img src="${privateTripPhoto(trip.id,trip.version,trip.photo.key)}" alt="${e(trip.photo.alt)}" width="96" height="72" loading="lazy">` : ''}
      <div><strong>${e(trip.name || 'Untitled trip')}</strong><p>${trip.kind === 'electronics' ? `${e(trip.meetingArea || 'Meeting area unset')} · ${trip.appointment === null ? 'Price unset' : formatUsd(trip.appointment)}` :
      `${e(trip.lakes.map(lake => lake.name).join(', ') || 'Lakes unset')} · ${trip.halfDay === null ? 'Half day unavailable' : 'Half day ' + formatUsd(trip.halfDay)} · ${trip.fullDay === null ? 'Full day unavailable' : 'Full day ' + formatUsd(trip.fullDay)}`}</p><p>${seasonLabel(trip)}</p>
      <a href="${editTripPath(trip.id)}" aria-label="Edit ${e(trip.name || 'Untitled trip')}">Edit</a> · <a href="${editTripPath(trip.id)}/remove" aria-label="Remove ${e(trip.name || 'Untitled trip')}">Remove</a>${transition(trip,catalog,csrf,tab === 'published' ? 'unpublish' : 'publish')}</div></li>`).join('')}</ul>` : '<p>No trips in this list.</p>'}
    <h2>Shared third-angler price</h2><form method="post" action="${tripsPath}">${versionInputs({version:0},catalog,csrf)}
      <div class="field"><label for="third-angler">Additional third angler (USD)</label><input id="third-angler" name="thirdAngler" inputmode="decimal" required value="${e(fields.thirdAngler ?? decimalUsd(catalog.thirdAnglerCents))}"></div>
      <button class="button button-primary" name="action" value="third-angler">Save shared price</button></form>`;
}

function seasonForms(trip: TripOffering, catalog: TripCatalog, csrf: string, tyson: boolean, fields: Record<string,string>, review: boolean): string {
  if (trip.kind !== 'fishing') return '';
  const mode = fields.action === 'season-mode' ? fields.seasonMode : trip.seasonMode;
  const label = mode === 'unset' ? 'Tyson must choose year-round or set a season before this trip can be confirmed.' : seasonLabel(trip);
  if (!trip.version) return `<h2>Season</h2><p>${label} Save the draft first.</p>`;
  const modeDraft = fields.action === 'season-mode';
  return `<h2>Season</h2><p>${label}</p>${tyson ? `<form method="post" action="${editTripPath(trip.id)}">${versionInputs(trip,catalog,csrf)}
      ${review && modeDraft ? `<p>Saved season type: ${e(trip.seasonMode)}.</p>${reviewInput(trip,catalog)}` : ''}
      <label for="season-mode">Season type</label><select name="seasonMode" id="season-mode"><option value="" disabled${mode === 'unset' ? ' selected' : ''}>Choose a season type</option>
      <option value="year-round"${mode === 'year-round' ? ' selected' : ''}>Year-round</option><option value="seasonal"${mode === 'seasonal' ? ' selected' : ''}>Seasonal</option></select>
      <button class="button button-secondary" name="action" value="season-mode">Save season type</button></form>` : '<p>Only Tyson can change season settings.</p>'}
    ${mode === 'seasonal' ? trip.lakes.map(lake => {
      const saved = trip.seasons.find(season => season.lake === lake.id);
      const draft = fields.action === 'season-lake' && fields.lake === lake.id ? fields : null;
      const value = (key: 'startsOn' | 'endsOn' | 'approach' | 'equipment') => e(draft ? draft[key] ?? '' : saved?.[key] ?? '');
  return `<details${draft ? ' open' : ''}><summary>${e(lake.name)} · ${saved?.open && !lake.seasonReview ? 'Configured' : 'Closed for approval'}</summary>
        ${tyson ? `<form method="post" action="${editTripPath(trip.id)}">${versionInputs(trip,catalog,csrf)}${hidden('lake',lake.id)}
          ${review && draft ? `<p>Saved dates: ${e(saved?.startsOn || 'Unset')} to ${e(saved?.endsOn || 'Unset')}. Saved approach: ${e(saved?.approach || 'Unset')}. Saved equipment: ${e(saved?.equipment || 'Unset')}.</p>${reviewInput(trip,catalog)}` : ''}
          <div class="calendar-times"><label>First day <input type="date" name="startsOn" value="${value('startsOn')}"></label><label>Last day <input type="date" name="endsOn" value="${value('endsOn')}"></label></div>
          <div class="field"><label>Approach <textarea name="approach" maxlength="2000">${value('approach')}</textarea></label></div>
          <div class="field"><label>Equipment <textarea name="equipment" maxlength="2000">${value('equipment')}</textarea></label></div>
          <label><input type="checkbox" name="open" value="1"${(draft ? draft.open === '1' : saved?.open) ? ' checked' : ''}> Open this lake for approval on these dates</label>
          <button class="button button-secondary" name="action" value="season-lake">Save season for ${e(lake.name)}</button></form>` :
          `<dl class="workspace-details"><dt>Dates</dt><dd>${value('startsOn') || 'Unset'} – ${value('endsOn') || 'Unset'}</dd><dt>Approach</dt><dd>${value('approach') || 'Unset'}</dd><dt>Equipment</dt><dd>${value('equipment') || 'Unset'}</dd></dl>`}</details>`;
    }).join('') : ''}`;
}

export function tripEditorBody(
  trip: TripOffering, catalog: TripCatalog, csrf: string, tyson: boolean, photos: readonly LibraryPhoto[],
  fields: Record<string,string> = {}, error = '', recover = '', reviewConflict = false,
): string {
  const savedPhoto = trip.photo;
  const editingDetails = fields.action === 'save';
  const draft = editingDetails ? fields : {};
  const field = (key: string, fallback = '') => e(draft[key] ?? fallback);
  const selected = tripLakeOptions(trip).map((lake,index) => ({ ...lake, index, checked: editingDetails
    ? draft['lake-' + index] === lake.id : trip.lakes.some(item => item.id === lake.id) }));
  const image = draft.staged ? privateTripPhoto(trip.id,0,draft.staged) : savedPhoto ? privateTripPhoto(trip.id,trip.version,savedPhoto.key) : '';
  const review = reviewConflict || Boolean(fields.reviewVersion);
  const editFields = review && editingDetails ? { ...draft, version: String(trip.version), catalogVersion: String(catalog.version) } : draft;
  return `<p><a href="${tripsPath}">All trips</a></p>${error ? `<div class="workspace-error" role="alert"><p>${e(error)}</p>
    ${editingDetails && review && trip.version ? `<details open><summary>Saved version ${trip.version}</summary><p>${e(trip.name)}</p><p>${e(trip.description)}</p>
      <p>${e(trip.lakes.map(lake => lake.name).join(', ') || trip.meetingArea)}</p><p>${trip.kind === 'fishing' ?
        'Half-day ' + (price(trip.halfDay) || 'unavailable') + ' · Full-day ' + (price(trip.fullDay) || 'unavailable') : 'Appointment ' + price(trip.appointment)}</p></details>` : ''}</div>` : ''}
    <form method="post" enctype="multipart/form-data" action="${editTripPath(trip.id)}" data-site-photo-editor>
    ${versionInputs(trip,catalog,csrf,editFields)}${hidden('kind',trip.kind)}${hidden('staged',draft.staged ?? '')}
    ${review && editingDetails && trip.version ? reviewInput(trip,catalog) : ''}
    <div class="field"><label for="trip-name">Trip name</label><input id="trip-name" name="name" maxlength="100" value="${field('name',trip.name)}"></div>
    <div class="field"><label for="trip-description">Description</label><textarea id="trip-description" name="description" maxlength="2000" rows="5">${field('description',trip.description)}</textarea></div>
    ${trip.kind === 'fishing' ? `<div class="calendar-times"><label>Half-day price (USD)<input name="halfDay" inputmode="decimal" value="${field('halfDay',price(trip.halfDay))}"></label><label>Full-day price (USD)<input name="fullDay" inputmode="decimal" value="${field('fullDay',price(trip.fullDay))}"></label></div><p>Leave a price blank to omit that length.</p>
      <div data-lake-picker><p data-chosen-lakes hidden></p><details><summary>Choose East Texas lakes</summary><label data-lake-search hidden>Search lakes <input type="search" maxlength="100"></label>
      <fieldset><legend>Lakes offered for this trip</legend>${selected.map(lake => `<label data-lake-option><input type="checkbox" name="lake-${lake.index}" value="${e(lake.id)}"${lake.checked ? ' checked' : ''}> <span>${e(lake.name)}</span></label>`).join('')}</fieldset></details>
      <div class="field"><label for="trip-custom-lake">Add another East Texas lake by name</label><input id="trip-custom-lake" name="newLake" maxlength="100" value="${field('newLake')}"></div><p>Guided trips take place on Texas waters.</p></div>` :
      `<div class="field"><label>Appointment price (USD)<input name="appointment" inputmode="decimal" value="${field('appointment',price(trip.appointment))}"></label></div>
       <div class="field"><label>Meeting area<input name="meetingArea" maxlength="200" value="${field('meetingArea',trip.meetingArea)}"></label></div>`}
    <h2>Trip photo</h2>${image ? `<figure class="testimonial-preview"><img src="${e(image)}" alt="${field('alt',savedPhoto?.alt ?? '')}"><figcaption>${e(savedPhoto?.credit ?? 'Photo saved for this edit')}</figcaption></figure>` : ''}
    <div class="field"><label for="trip-library-photo">Choose a website photo</label><select id="trip-library-photo" name="library"><option value="">Keep the current photo</option>
    ${photos.map(photo => `<option value="${e(photo.token)}"${draft.library === photo.token ? ' selected' : ''}>${e(photo.name)}</option>`).join('')}</select></div>
    <div class="field"><label>Or upload a JPEG or PNG (up to 8 MB and 20 megapixels)<input type="file" name="photo" accept="image/jpeg,image/png"></label></div>
    ${photoCropControls}
    <div class="field"><label>Photo description <input name="alt" maxlength="160" value="${field('alt',savedPhoto?.alt ?? '')}"></label></div>
    <div class="field"><label>Photo credit <input name="credit" maxlength="200" value="${field('credit',savedPhoto?.credit ?? '')}"></label></div>
    <label><input type="checkbox" name="permission" value="1"${draft.permission === '1' ? ' checked' : ''}> The business has permission to publish a new upload.</label>
    <button class="button button-primary" name="action" value="save">${trip.version ? 'Save trip' : 'Save unpublished draft'}</button>${recover}</form>
    ${trip.version ? `<div class="workspace-actions">${transition(trip,catalog,csrf,trip.state === 'published' ? 'unpublish' : 'publish')}<a href="${editTripPath(trip.id)}/remove" aria-label="Remove ${e(trip.name || 'Untitled trip')}">Remove</a></div>` : ''}
    ${seasonForms(trip,catalog,csrf,tyson,fields,review)}<script src="/assets/site-photos.js" defer></script>`;
}
