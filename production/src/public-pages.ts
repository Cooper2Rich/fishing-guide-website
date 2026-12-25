import { INITIAL_PRICES } from './domain/quotes.ts';
import type { PriceVersion } from './domain/quotes.ts';
import { formatUsd } from './domain/money.ts';
import { seasonalDetails } from './readiness-view.ts';
import { CLOSED_READINESS } from './readiness-policy.ts';
import type { Readiness } from './readiness-policy.ts';
import { templates } from './public-templates.ts';
import { bookingTerms, cancellationTerms, privacyTerms } from './booking-policy.ts';
import { canonicalLink } from './search-discovery.ts';
import { publishedTrips, tripPath, tripPhotoPath } from './domain/trip-offerings.ts';
import type { TripCatalog, TripOffering } from './domain/trip-offerings.ts';
import { chicagoDate } from './readiness-policy.ts';

const phone = '(903) 286-3878';
const phoneLink = 'tel:+19032863878';
const licenseUrl = 'https://tpwd.texas.gov/regulations/outdoor-annual/licenses/fishing-licenses-stamps-tags-packages/fishing-licenses-and-packages';
const parkUrl = 'https://tpwd.texas.gov/regulations/outdoor-annual/licenses/fishing-licenses-stamps-tags-packages/free-fishing-opportunities';
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const link = (href: string, label: string) => `<a href="${escape(href)}">${escape(label)}</a>`;
const image = (file: string, alt: string, eager = false) => `<img src="/assets/${file}.jpg" alt="${escape(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
const button = (href: string, text: string) => `<a class="button button-primary" href="${escape(href)}">${escape(text)} <span aria-hidden="true">↗</span></a>`;
const photoFigure = (file: string, alt: string) => `<figure class="hero-landscape">${image(file, alt, true)}</figure>`;
const heading = (title: string, description: string, eyebrow = 'CAST. HOOK. REMEMBER.', photo = '') => {
  const copy = `<p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="page-description">${description}</p>`;
  return photo ? `<section class="page-heading page-split container"><div class="hero-copy">${copy}</div>${photo}</section>` : `<section class="page-heading container">${copy}</section>`;
};
const call = button(phoneLink, `Call ${phone}`);

const preparation = 'Bring water, your required fishing license, weather-appropriate clothing and sun protection. Optional snacks should fit in a small bag inside a gallon-sized Ziploc bag. Arrange personal fishing equipment with me before your trip; I must approve what comes aboard.';
const license = `<p>A Texas fishing license with a freshwater endorsement is generally required unless exempt. Check ${link(licenseUrl, 'current TPWD fishing-license requirements')} for your circumstances.</p><p>The state-park fishing exemption applies within Purtis Creek State Park Lake; it does not cover every boat trip near a park. Entry fees and other fishing rules still apply. Read ${link(parkUrl, 'TPWD state-park fishing guidance')}.</p>`;
const legalGate = '<p class="review-note">Confirm the final destination, current TPWD rules and lake access with Tyson before your trip. <a href="/booking-terms">Booking and cancellation policy</a> · <a href="/privacy">Privacy policy</a>.</p>';
const sequence = (publicReview = false) => `<section class="reservation-steps"><p class="eyebrow">HOW A RESERVATION WORKS</p><h2>A request is the beginning.</h2><ol><li><strong>01 · Request received</strong><p>Share the trip you have in mind. A request does not reserve a date.</p></li><li><strong>02 · Tyson reviews</strong><p>I check availability and agree the destination, exact hours, meeting point, gear and final quote with you.</p></li><li><strong>03 · Payment arrangements</strong><p>Call to agree payment and confirmation. Phone bookings do not require an online deposit. Online payments are unavailable at launch.</p></li><li><strong>04 · Reservation confirmed</strong><p>Tyson confirms phone bookings directly. For an online-deposit reservation when available, verified payment of the $75 deposit confirms it; the deposit is credited toward the trip total.</p></li></ol><p class="review-note">${publicReview ? 'Online requests, messages and payments are unavailable in this public preview.' : 'Send an unpaid request or call to book. No automated email is sent at launch.'} Call me to discuss a trip.</p><p><a href="/booking-terms">Booking, cancellation and refund policy</a> · <a href="/privacy">Privacy policy</a></p></section>`;
const money = (cents: number) => formatUsd(cents, true);
const rateUnavailable = '<p class="rate-note">Current trip rates are unavailable. Call Tyson at (903) 286-3878 for current rates and arrangements.</p>';
function rateTable(prices: PriceVersion | null): string {
  if (!prices) return rateUnavailable;
  const { base, extraOne } = prices.rates;
  const rows = [['Bass · half day', base.bassHalf], ['Bass · full day', base.bassFull], ['Crappie · half day', base.crappieHalf], ['Crappie · full day', base.crappieFull], ['White bass / hybrids · half day', base.hybridsHalf]] as const;
  return `<div class="rate-table-wrap"><table class="rate-table"><caption>Fishing trip totals · USD</caption><thead><tr><th scope="col">Trip</th><th scope="col">1–2 anglers</th><th scope="col">3 anglers</th></tr></thead><tbody>${rows.map(([label, amount]) => `<tr><th scope="row">${label}</th>${[0, extraOne].map(extra => `<td>${money(amount + extra)}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="rate-note">Add a third angler for ${money(extraOne)}. White Bass / Hybrids are half-day only. Electronics set-up is ${money(base.electronics)}, with no fishing-party surcharge. Check current seasonal dates or call to discuss availability.</p>`;
}

interface Lake { slug: string; name: string; location: string; overview: string; alt: string; types: string; info: string }
const lakes: Lake[] = [
  { slug: 'lake-athens', name: 'Lake Athens', location: 'Athens, Texas · Henderson County', overview: 'Vegetated shorelines, timber, and open water just east of Athens. Explore largemouth bass, or bring the family for springtime crappie fishing with me.', alt: 'Lake Athens, with the shore and water in view', types: 'Bass · Spring crappie', info: 'https://tpwd.texas.gov/fishboat/fish/recreational/lakes/athens/' },
  { slug: 'purtis-creek', name: 'Purtis Creek', location: 'Eustace, Texas · Purtis Creek State Park Lake', overview: 'A smaller East Texas lake with standing timber and sheltered coves. Learn a new approach or get to know the water on a bass fishing trip within Purtis Creek State Park.', alt: 'Water and wooded shoreline at Purtis Creek State Park Lake', types: 'Bass only', info: 'https://tpwd.texas.gov/state-parks/purtis-creek' },
  { slug: 'cedar-creek', name: 'Cedar Creek', location: 'East Texas · Cedar Creek Reservoir', overview: 'Broad creek arms, coves, and open-water structure west of Athens. Plan a bass trip, or bring the family for seasonal crappie and white bass/hybrid fishing on Cedar Creek.', alt: 'Daytime aerial photograph showing broad open water at Cedar Creek Reservoir', types: 'Bass · Spring crappie · Seasonal White Bass / Hybrids', info: 'https://tpwd.texas.gov/fishboat/fish/recreational/lakes/cedar_creek/' },
  { slug: 'other-texas', name: 'Other East Texas Waters', location: 'East Texas · Depending on your trip', overview: 'Have another lake in mind for bass fishing? Recommend an East Texas lake to me. Half-day or full-day bass trips may be possible depending on location, access, and availability.', alt: 'A family sharing time fishing aboard a boat', types: 'Bass · Feasibility review first', info: 'https://tpwd.texas.gov/fishboat/fish/recreational/lakes/' },
];
export const lakePhoto = (slug: string) => { const lake = lakes.find(l => l.slug === slug)!; return photoFigure(slug === 'other-texas' ? 'family-fishing' : slug, lake.alt); };
const lakeImage = (slug: string) => image(slug, lakes.find(l => l.slug === slug)!.alt, true);
const lakeCards = lakes.map(lake => `<article class="lake-card"><a href="/lakes/${lake.slug}"><div class="lake-card-image">${image(lake.slug === 'other-texas' ? 'family-fishing' : lake.slug, lake.alt)}</div><div class="lake-card-info"><div><h3>${lake.name}</h3><p class="lake-subtitle">${lake.location}</p></div><span class="arrow-circle" aria-hidden="true">↗</span></div></a><p class="lake-card-description">${lake.overview}</p></article>`).join('');

const credits = `<div class="footer-photo-credits container" id="photo-credits"><details><summary>Photo credits &amp; licenses</summary><ul><li>Lake Athens, “Lake Athens 1, Athens, Texas” — Nicolas Henderson · ${link('https://www.flickr.com/photos/texasbackroads/8534467047/', 'Original photograph')} · ${link('https://creativecommons.org/licenses/by/2.0/', 'CC BY 2.0')}.</li><li>Purtis Creek — badkarmatx007 · ${link('https://commons.wikimedia.org/wiki/File:Purtis_Creek_State_Park_-_panoramio.jpg', 'Original photograph')} · ${link('https://creativecommons.org/licenses/by/3.0/', 'CC BY 3.0')}.</li><li>Cedar Creek, “11449-39” — Brent Eckley / Quickpics.net · ${link('https://www.flickr.com/photos/96831183@N08/49588586992/', 'Original photograph')} · ${link('https://creativecommons.org/licenses/by/2.0/', 'CC BY 2.0')}.</li><li>Family fishing — Water Sports Foundation photo library (individual photographer not specified) · ${link('https://www.watersportsfoundation.com/media/photos-family-fishing-on-a-boat/', 'Source and promotional-use license')}. Location unspecified; representative family image, not a photograph of my guided client trips.</li></ul><p>No AI generation, generative fill or retouching. Provider image sizes retained; responsive display crops only. ${link('/photo-sources.json', 'Full photograph provenance')}.</p></details></div>`;

function template(name: string, values: Record<string, string> = {}, prices: PriceVersion | null = INITIAL_PRICES): string {
  const defaults: Record<string, string> = { phone, phoneLink, halfDayPrice: prices ? money(prices.rates.base.bassHalf) : 'Call for rates', fullDayPrice: prices ? money(prices.rates.base.bassFull) : 'Call for rates', electronicsPrice: prices ? money(prices.rates.base.electronics) : 'Call for rates', whiteBassPrice: prices ? money(prices.rates.base.hybridsHalf) : 'Call for rates', extraOne: prices ? money(prices.rates.extraOne) : 'Call for rates', extraTwo: prices ? money(prices.rates.extraTwo) : 'Call for rates', lakes: lakeCards, image: image('lake-athens', lakes[0]!.alt, true), heroImage: image('lake-athens', lakes[0]!.alt, true), familyImage: image('family-fishing', lakes[3]!.alt, true), license };
  const rendered = (templates[name] ?? '').replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? defaults[key] ?? '').replace('The guide will confirm your actual trip plan.', 'I’ll confirm your actual trip plan.');
  return prices ? rendered : rendered.replace(/<p class="section-footnote">[\s\S]*?<\/p>/g, rateUnavailable)
    .replace(/<p>Add one angler[\s\S]*?<\/p>/g, rateUnavailable);
}

export function layout(path: string, title: string, body: string, publicReview = false): string {
  const nav = [['/', 'Home'], ['/lakes', 'Lakes'], ['/about', 'About'], ['/testimonials', 'Client Testimonials'], ['/book-a-trip', 'Book a Trip'], ['/merch', 'Merch'], ['/faq', 'FAQ']];
  const navigation = `<nav class="site-nav" aria-label="Main navigation"><ul>${nav.map(([href = '', label = '']) => `<li><a href="${href}"${path === href || href !== '/' && path.startsWith(href + '/') ? ` aria-current="${path === href ? 'page' : 'location'}"` : ''}>${label}</a></li>`).join('')}</ul></nav>`;
  return template('layout', { title: escape(title), service: 'Tyson Rich Outdoors', body, navigation, area: 'Athens, Texas &amp; East Texas waters.', photoCredits: credits + '<p class="container"><a href="/booking-terms">Booking and cancellation policy</a> · <a href="/privacy">Privacy policy</a></p>', previewBadge: publicReview ? '<span class="demo-badge" title="Public preview. Online requests, messages and payments are unavailable.">Public preview</span>' : '', previewFooter: publicReview ? 'Public preview · Call to discuss a trip' : 'Call to book · Unpaid requests welcome', workspaceLink: publicReview ? '' : '<a href="/guide">Guide workspace <span aria-hidden="true">↗</span></a>' })
    .replace('</head>', canonicalLink(path) + '</head>')
    .replace('  <link rel="stylesheet" href="/assets/guide.css">', '').replace('  <link rel="stylesheet" href="/assets/merch.css">', '  <link rel="stylesheet" href="/assets/public.css">')
    .replace(/ {2}<script[^>]*><\/script>\r?\n/g, '')
    .replace('All guide trips in Texas. Trips require guide confirmation.', 'All guide trips in Texas. Call to book or request a trip; Tyson confirms arrangements.');
}

function booking(duration: 'half-day' | 'full-day' | 'electronics-setup', prices: PriceVersion | null, publicReview = false): string {
  const rates = rateTable(prices);
  const electronics = duration === 'electronics-setup';
  const title = electronics ? 'Electronics set-up.' : duration === 'half-day' ? 'A half-day on the water.' : 'Make a full day of it.';
  return heading(title, electronics ? 'Your boat. Your electronics. A personal appointment in the Athens, Texas area.' : 'Learn a new approach or master a lake. Let’s plan your time on Texas water.', electronics ? 'YOUR BOAT. TUNED FOR YOU.' : 'YOUR NEXT GOOD DAY', lakePhoto('cedar-creek')) + `<section class="container public-booking"><div><div class="electronics-service-card"><p class="eyebrow">${electronics ? 'PERSONAL APPOINTMENT' : 'GUIDED FISHING'}</p><h2>${prices ? money(prices.rates.base[electronics ? 'electronics' : duration === 'half-day' ? 'bassHalf' : 'bassFull']) : 'Call for current rates'} <span>USD${electronics ? '' : ' · 1–2 anglers'}</span></h2><p>${electronics ? 'I’ll come aboard your boat and tune your onboard fishing electronics. Tell me the boat, equipment makes/models and what you would like tuned. I’ll confirm location, appointment length and equipment before approving the appointment.' : 'Bass trips are available on Lake Athens, Purtis Creek and Cedar Creek. Rods, tackle and artificial lures are included. Tell me whether you want to try a Texas rig, wacky rig, deeper crankbait fishing or another technique.'}</p></div>${electronics ? '<div class="content-rule"><h3>One personal appointment.</h3><p>No additional-angler surcharge. We’ll agree the location and duration in my approval.</p></div>' : rates + `<div class="content-rule"><h3>Before we head out</h3><p>${preparation}</p></div><div class="content-rule"><h3>Seasonal trips · Call or request</h3><p>Spring crappie is half/full day on Lake Athens or Cedar Creek, with rods and live bait over brush piles and limited instruction. White Bass / Hybrids are seasonal half-day trips on Cedar Creek only. See current seasonal dates and equipment on the Seasonal Trips page, or call to discuss availability.</p>${link('/about/seasonal-trips', 'Explore Seasonal Trips ↗')}</div>`}<div class="preview-call"><h3>Let’s talk through your trip.</h3><p>${publicReview ? 'Online requests are not open in this preview.' : 'Online requests are temporarily unavailable.'} Call me to book or discuss availability and arrangements.</p>${call}</div>${!electronics ? license + legalGate : ''}</div><aside>${sequence(publicReview)}</aside></section>`;
}

function faq(prices: PriceVersion | null): string {
  return template('faq', { image: lakeImage('purtis-creek') }, prices)
    .replace('Bring your required license. The state park exception applies at Purtis Creek State Park Lake; requirements depend on the final destination.', 'Bring your required license unless exempt. Confirm requirements for the final destination with Tyson.')
    .replace('Choose “I’d like to bring personal equipment” on the fishing-trip form and describe your gear, or discuss it when you call.', 'Choose personal equipment on the fishing form and describe what you want to bring, or discuss it when you call.')
    .replace('Send a lake recommendation', 'Discuss a lake recommendation')
    .replace('I’ll confirm seasonal dates and conditions.', 'Call or send a seasonal trip request with your preferred date. I’ll confirm dates, conditions, approach and equipment before booking.')
    .replace('This demo holds inquiries in the guide inbox until the server restarts and does not collect payment or send messages automatically.', 'A request is not a reservation. No payment is collected with a request. Call Tyson to agree payment and confirmation; online payments and automated email are unavailable at launch.')
    .replace('</section>\n</div>', `<details><summary>How do booking and payment work?</summary>${bookingTerms}</details><details><summary>How much does a fishing trip cost?</summary>${rateTable(prices)}</details><details><summary>What happens if weather or plans change?</summary>${cancellationTerms}</details><details><summary>How is my information used?</summary>${privacyTerms}</details>${legalGate}</section>\n</div>`);
}

/** Canonical public paths; all text is rendered on the server and no scripts are required. */
export const publicPaths = ['/', '/lakes', ...lakes.map(l => `/lakes/${l.slug}`), '/about', '/about/bass-fishing', '/about/seasonal-trips', '/about/guide-origin', '/testimonials', '/book-a-trip', '/book-a-trip/half-day', '/book-a-trip/full-day', '/book-a-trip/electronics-setup', '/merch', '/faq', '/booking-terms', '/privacy'];
export const publicPricePaths = ['/', '/about/bass-fishing', '/about/seasonal-trips', '/book-a-trip', '/book-a-trip/half-day', '/book-a-trip/full-day', '/book-a-trip/electronics-setup', '/faq'];

export function renderPublicPage(path: string, prices: PriceVersion | null = INITIAL_PRICES, readiness: Readiness = { id: CLOSED_READINESS, entries: [] }, now = Date.now(), publicReview = false): string | undefined {
  const rates = rateTable(prices);
  const pricedTemplate = (name: string, values: Record<string, string> = {}) => template(name, values, prices);
  let title: string;
  let body: string;
  if (path === '/booking-terms') { title = 'Booking and cancellation policy'; body = heading(title, 'Call to book or send an unpaid request. Tyson confirms your arrangements.') + `<section class="container public-bottom"><h2>Booking and payment</h2>${bookingTerms}<h2>Cancellation, date changes and refunds</h2>${cancellationTerms}</section>`; }
  else if (path === '/privacy') { title = 'Privacy policy'; body = heading(title, 'How Tyson Rich Outdoors handles your information.') + `<section class="container public-bottom">${privacyTerms}</section>`; }
  else if (path === '/') {
    title = 'Cast. Hook. Remember.';
    body = pricedTemplate('home').replace('I’ll confirm availability and final trip arrangements.', 'Request → Tyson approval → $75 deposit → confirmed reservation.').replace('Start online or give me a call. We’ll plan your day together.', 'Explore trip options or give me a call. We’ll plan your day together.');
  } else if (path === '/lakes') { title = 'Lakes'; body = pricedTemplate('lakes', { image: lakeImage('purtis-creek') }); }
  else if (path === '/about') { title = 'About'; body = pricedTemplate('about', { image: lakeImage('cedar-creek') }); }
  else if (path === '/about/guide-origin') { title = 'My story'; body = pricedTemplate('origin', { guide: 'Tyson Rich', origin: 'I’ll share my personal story, background and a guide portrait here when they are ready. In the meantime, tell me what you have in mind for your next day on the water.' }); }
  else if (path === '/about/bass-fishing') {
    title = 'Bass fishing'; body = pricedTemplate('fishing', { type: 'Bass', typeId: 'bass', description: 'Learn a new approach or master a lake. Build confidence with a technique or get to know the water with me.', approachTitle: 'Learn a new approach.', approachSubtitle: 'Or master a lake.', expectations: 'I can teach most bass fishing techniques, including a Texas rig, wacky rig and deeper crankbait fishing. Ask me about other techniques you’d like to try.', image: image('cedar-creek', lakes[2]!.alt), photoLabel: 'CEDAR CREEK RESERVOIR · TEXAS', equipment: 'Rods, tackle and artificial lures are included.', preparation, lakes: `<ul>${lakes.slice(0, 3).map(l => `<li>${link(`/lakes/${l.slug}`, l.name)}</li>`).join('')}</ul>`, weather: 'Conditions and catch rates vary. I’ll confirm arrangements with you. Booking and cancellation terms require approval before live checkout.' }) + `<section class="container public-bottom">${rates}${legalGate}</section>`;
  } else if (path === '/about/seasonal-trips') {
    title = 'Seasonal Trips';
    const seasonalIntroduction = pricedTemplate('seasonal').split('<section class="container seasonal-options"')[0]!;
    body = seasonalIntroduction + `<section class="container seasonal-options" aria-label="Seasonal fishing trips">${seasonalDetails(readiness, now, true)}</section><section class="container public-bottom"><p>No full-day White Bass / Hybrids or seasonal trips on Purtis Creek. Call to discuss dates for services currently closed. Exact hours and meeting arrangements are set on each approval.</p>${rates}${sequence(publicReview)}</section>`;
  } else if (path === '/book-a-trip') {
    title = 'Book a trip'; body = pricedTemplate('book').replace('Start online or give me a call. I’ll confirm availability and help you plan the day.', 'Explore the trip options or give me a call. I’ll check availability and help you plan the day.').replace('Book online', 'Explore trip options').replace('Online requests require my confirmation; no payment is collected in this demo.', 'Choose a trip to request, or call me to discuss your plans. No payment is collected with a request.').replace('Recommend a lake ↗', 'Discuss another lake ↗') + `<section class="container public-bottom">${rates}${sequence(publicReview)}</section>`;
  } else if (['/book-a-trip/half-day', '/book-a-trip/full-day', '/book-a-trip/electronics-setup'].includes(path)) {
    const duration = path.split('/').at(-1) as 'half-day' | 'full-day' | 'electronics-setup';
    title = duration === 'electronics-setup' ? 'Electronics set-up' : `${duration === 'half-day' ? 'Half-day' : 'Full-day'} fishing`; body = booking(duration, prices, publicReview);
  } else if (path === '/faq') { title = 'FAQ'; body = faq(prices); }
  else if (path === '/testimonials') { title = 'Client Testimonials'; body = heading('Client Testimonials', 'Good company. A few good casts.<br>The kind of day you talk about later.', 'STORIES FROM THE WATER', lakePhoto('lake-athens')) + `<section class="container public-bottom"><div class="guide-empty"><p class="eyebrow">STORIES TO COME</p><h2>Real stories. Coming soon.</h2><p>I’ll add client stories and trip photographs here when they have been supplied and approved with permission.</p>${button('/book-a-trip', 'Explore trips')}</div></section>`; }
  else if (path === '/merch') { title = 'Merch'; body = heading('Wear the good days.', 'Tyson Rich Outdoors merchandise.<br>A little of the water, wherever you go.', 'CAST. HOOK. REMEMBER.', lakePhoto('cedar-creek')) + `<section class="container public-bottom"><div class="guide-empty"><p class="eyebrow">MERCH COMING SOON</p><h2>Something worth taking home.</h2><p>Approved product photographs and verified Square shop links will appear here when the collection is ready.</p><p>No items are available to purchase yet. Call me with merchandise questions.</p>${call}${link('/book-a-trip', 'Explore trips ↗')}</div></section>`; }
  else {
    const lake = lakes.find(l => path === `/lakes/${l.slug}`);
    if (!lake) return undefined;
    title = lake.name;
    if (lake.slug === 'other-texas') { body = heading(lake.name, lake.overview, lake.location, lakePhoto('other-texas')) + `<section class="container editorial-grid"><div class="editorial-copy"><p class="eyebrow">RECOMMENDATION FIRST</p><h2>A different lake<br>in mind?</h2><p>Tell me which East Texas lake or town you’re considering. I’ll review access, location and feasibility before we discuss a possible half-day or full-day bass trip.</p><p>This is a recommendation, not a priced package or reservation. Seasonal trips stay limited to their listed waters.</p></div><div class="editorial-copy"><div class="content-rule"><h3>Let’s talk about it.</h3><p>Online recommendations are not open in this preview. Call me with your lake suggestion.</p>${call}</div></div></section><section class="container public-bottom">${license}${legalGate}</section>`; }
    else body = pricedTemplate('lake', { lake: lake.name, slug: lake.slug, overview: lake.overview, location: lake.location, types: lake.types, tripDescription: lake.slug === 'purtis-creek' ? 'Learn a new approach or master this lake on a half-day or full-day bass fishing trip. Seasonal species are not offered here.' : 'Choose half-day or full-day bass fishing. Spring crappie is available by seasonal arrangement on Lake Athens and Cedar Creek; Cedar Creek also offers seasonal half-day White Bass / Hybrids. Call me to discuss seasonal dates and gear.', gallery: `<figure class="public-lake-photo">${image(lake.slug, lake.alt, true)}<figcaption>${lake.name}, Texas</figcaption></figure>`, requirements: `${license}<p>${link(lake.info, `Official TPWD ${lake.name} information`)}</p>${legalGate}` }).replace('<p class="requirements-date">TPWD guidance checked October 17, 2026. Check current rules and conditions before your trip.</p>', '');
  }
  if (path !== '/about/seasonal-trips' && publicPricePaths.includes(path)) body += '<section class="container public-bottom"><p><a href="/about/seasonal-trips">Current seasonal dates, approach and equipment</a>. Call or request a preferred date; Tyson confirms seasonal availability before booking.</p></section>';
  if (publicReview) body = body.replaceAll('Book online', 'Explore trips');
  return layout(path, title, body.replaceAll('<br>', '<br> '), publicReview);
}

const fishingLengths = (trip: TripOffering) => ([['half-day','Half-day',trip.halfDay],['full-day','Full-day',trip.fullDay]] as const).filter(row => row[2] !== null);
const requestLink = (trip: TripOffering, route: string, lake = '') => '/book-a-trip/' + route + '?' + new URLSearchParams({ trip:trip.id, ...(lake ? { lake } : {}) });
function tripPrices(catalog: TripCatalog | null, trips: readonly TripOffering[]): string {
  if (!catalog) return rateUnavailable;
  if (!trips.length) return '<p>No trips are currently listed here. Call Tyson to discuss availability.</p>';
  const rows = trips.flatMap<readonly [string,number|null,number|null]>(trip => trip.kind === 'electronics' ? [[trip.name,trip.appointment,null] as const] :
    fishingLengths(trip).map(([,label,amount]) => [trip.name + ' · ' + label,amount,amount!+catalog.thirdAnglerCents] as const));
  return `<div class="rate-table-wrap"><table class="rate-table"><caption>Trip totals · USD</caption><thead><tr><th scope="col">Trip</th><th scope="col">Base</th><th scope="col">3 anglers</th></tr></thead><tbody>
    ${rows.map(([name,base,third]) => `<tr><th scope="row">${escape(name)}</th><td>${base === null ? 'Call' : money(base)}</td><td>${third === null ? 'Not applicable' : money(third)}</td></tr>`).join('')}</tbody></table></div>
    ${trips.some(trip => trip.kind === 'fishing') ? `<p>Fishing prices include up to two anglers. Add a third for ${money(catalog.thirdAnglerCents)}.</p>` : ''}`;
}

function tripCard(trip: TripOffering, now: number): string {
  const today = chicagoDate(now);
  const windows = trip.seasons.filter(season => season.open && season.endsOn >= today);
  const lakeNames = trip.lakes.map(lake => lakes.some(page => page.slug === lake.id) ? link('/lakes/' + lake.id,lake.name) : escape(lake.name));
  const photo = trip.photo ? `<figure class="trip-card-photo"><img src="${escape(tripPhotoPath(trip))}" alt="${escape(trip.photo.alt)}" loading="lazy" width="480" height="300"><figcaption>${escape(trip.photo.credit)}</figcaption></figure>` : '';
  return `<article class="seasonal-trip-card" id="${escape(trip.id)}">${photo}<h3>${link(tripPath(trip.id),trip.name)}</h3><p>${escape(trip.description)}</p>
    ${trip.kind === 'electronics' ? `<p>${escape(trip.meetingArea)} · ${money(trip.appointment!)} per appointment</p>` :
      `<p>${lakeNames.join(' · ')}</p><p>${fishingLengths(trip).map(([,label,amount]) => escape(label) + ' ' + money(amount!)).join(' · ')}</p>
       ${trip.seasonMode === 'year-round' ? '' : !windows.length ? '<p>Call or send a request to discuss dates. Tyson has not opened a current season.</p>' :
        `<details><summary>Season dates, approach and equipment</summary>${windows.map(season => `<p><strong>${escape(trip.lakes.find(lake => lake.id === season.lake)?.name ?? season.lake)}</strong> · ${escape(season.startsOn)} through ${escape(season.endsOn)}, inclusive.</p>
          <p>${escape(season.approach)}</p><p>${escape(season.equipment)}</p>`).join('')}</details>`}`}
    <p>${link(tripPath(trip.id),'View trip')}</p></article>`;
}
const tripList = (trips: readonly TripOffering[], now: number) => trips.length
  ? `<div class="trip-grid trip-catalog-grid">${trips.map(trip => tripCard(trip,now)).join('')}</div>`
  : '<p>No trips are currently listed here. Call Tyson to discuss arrangements.</p>';

export function isCatalogPage(path: string): boolean {
  return publicPricePaths.includes(path) || /^\/book-a-trip\/trips\/[a-z0-9-]{1,40}$/.test(path)
    || lakes.some(lake => lake.slug !== 'other-texas' && path === '/lakes/' + lake.slug);
}
export function renderCatalogPage(path: string, catalog: TripCatalog | null, now = Date.now(), requested = '', formAvailable = false): { html: string; status: number } {
  const trips = publishedTrips(catalog);
  const catalogSection = (offers: readonly TripOffering[] = trips) =>
    `<section class="container public-bottom"><h2>Trips offered</h2>${tripList(offers,now)}${catalog ? tripPrices(catalog,offers) : rateUnavailable}</section>`;
  const unavailable = () => layout(path,'Trip availability',heading('Current trip availability',catalog ? 'This trip is currently unavailable.' : 'Current trip offerings are unavailable. Call Tyson for current rates and arrangements.')
    + `<section class="container public-bottom">${call} ${link('/book-a-trip','See current trips')}</section>`);
  if (path.startsWith('/book-a-trip/trips/') || path === '/about/bass-fishing') {
    const id = path === '/about/bass-fishing' ? 'bass' : path.split('/').at(-1);
    const trip = trips.find(item => item.id === id);
    if (!trip) return { html:unavailable(), status:catalog ? 404 : path === '/about/bass-fishing' ? 200 : 503 };
    const choices = trip.kind === 'electronics'
      ? [link(requestLink(trip,'electronics-setup'),'Request appointment')]
      : fishingLengths(trip).map(([route,label]) => link(requestLink(trip,route),'Request ' + label.toLowerCase()));
    return { html:layout(path,trip.name,heading(escape(trip.name),escape(trip.description)) +
      `<section class="container public-bottom">${tripCard(trip,now)}<div class="button-row">${choices.join(' ')} ${call}</div><p>A request does not hold a date. Online booking and payment are unavailable.</p></section>`), status:200 };
  }
  if (path === '/about/seasonal-trips') {
    const seasonal = trips.filter(trip => trip.kind === 'fishing' && trip.seasonMode === 'seasonal');
    return { html:layout(path,'Seasonal trips',heading('Seasonal trips','Call or send a request to discuss fishing dates and gear.', 'SEASONS ON THE WATER',lakePhoto('other-texas'))
      + catalogSection(seasonal) + `<section class="container public-bottom">${call}</section>`), status:200 };
  }
  if (path === '/book-a-trip/half-day' || path === '/book-a-trip/full-day' || path === '/book-a-trip/electronics-setup') {
    const duration = path.split('/').at(-1);
    const matches = trips.filter(trip => (requested ? trip.id === requested : true) &&
      (duration === 'electronics-setup' ? trip.kind === 'electronics' : trip.kind === 'fishing' && (duration === 'half-day' ? trip.halfDay : trip.fullDay) !== null));
    if (requested && !matches.length || !catalog) return { html:unavailable(), status:catalog ? 404 : requested ? 503 : 200 };
    return { html:layout(path,'Request a trip',heading('Let’s talk about your trip.',formAvailable ? 'Choose a trip or call Tyson.' : 'Online requests are temporarily unavailable. Call Tyson to discuss availability and arrangements.', 'YOUR NEXT GOOD DAY',lakePhoto('cedar-creek'))
      + catalogSection(matches) + `<section class="container public-bottom">${call} ${link('/book-a-trip','See all trips')}</section>`), status:200 };
  }
  if (path === '/book-a-trip') {
    const html = layout(path,'Book a trip',heading('Book a trip.', 'Choose an offered trip or call Tyson to discuss availability.', 'YOUR NEXT GOOD DAY',lakePhoto('lake-athens')) +
      catalogSection() + `<section class="container public-bottom"><p>${link('/lakes/other-texas','Recommend another East Texas lake')}</p>${call}${sequence()}</section>`);
    return { html,status:200 };
  }
  const lake = lakes.find(item => path === '/lakes/' + item.slug);
  if (lake) {
    const offered = trips.filter(trip => trip.lakes.some(item => item.id === lake.slug));
    const overview = lake.overview.split('. ')[0]! + '.';
    const photos = `<figure class="public-lake-photo">${image(lake.slug,lake.alt,true)}<figcaption>${lake.name}, Texas</figcaption></figure>`;
    return { html:layout(path,lake.name,heading(lake.name,overview,lake.location,photos) +
      `<section class="container public-bottom"><h2>Trips on ${escape(lake.name)}</h2>${offered.length ?
        `<ul>${offered.map(trip => `<li>${link(tripPath(trip.id),trip.name)} · ${fishingLengths(trip).map(([duration,label]) => link(requestLink(trip,duration,lake.slug),label)).join(' · ')}</li>`).join('')}</ul>` :
        '<p>No current trips are listed for this lake. Call Tyson about availability.</p>'}${tripPrices(catalog,offered)}${call}</section>
        <section class="container lake-rules"><h2>Licenses, access and lake rules</h2>${license}<p>${link(lake.info,'Official TPWD lake information')}</p>${legalGate}</section>`), status:200 };
  }
  const base = renderPublicPage(path,null)!;
  if (path === '/') return { html:base.replace(/<section class="section experience-section" id="trip-options">[\s\S]*?<\/section>/, () => catalogSection()).replace('Request → Tyson approval → $75 deposit → confirmed reservation.','Tyson confirms availability and final trip arrangements.'),status:200 };
  if (path === '/faq') {
    const html = base.replace(/<details><summary>What are the Seasonal Trips\?[\s\S]*?<\/details>/, '<details><summary>What are the Seasonal Trips?</summary><p><a href="/about/seasonal-trips">See current season dates and arrangements.</a></p></details>')
      .replace(/<details><summary>(When can I book a crappie trip|Can I fish another East Texas lake|What is an electronics set-up trip)[\s\S]*?<\/details>/g,'')
      .replace(rateUnavailable,() => tripPrices(catalog,trips));
    return { html,status:200 };
  }
  return { html:base,status:200 };
}

const redirects: Record<string, string> = {
  '/about/crappie-fishing': '/about/seasonal-trips', '/about/white-bass-hybrids-fishing': '/about/seasonal-trips#white-bass-hybrids',
  '/electronics': '/book-a-trip/electronics-setup', '/electronics-setup': '/book-a-trip/electronics-setup',
  '/cart': '/merch', '/checkout': '/merch', '/merch/cart': '/merch', '/merch/checkout': '/merch', '/orders': '/merch',
  '/merch/item': '/merch', '/merch/receipt': '/merch', '/photo-credits': '/#photo-credits',
  '/guide/merch': '/guide', '/guide/merchandise': '/guide', '/guide/products': '/guide', '/guide/orders': '/guide',
};
export function publicRedirect(path: string): string | undefined {
  if (path.endsWith('/') && path !== '/' && publicPaths.includes(path.slice(0, -1))) return path.slice(0, -1);
  if (path.startsWith('/merch/') || path.startsWith('/shop/') || path === '/shop') return '/merch';
  if (path.startsWith('/guide/merch/')) return '/guide';
  return redirects[path];
}

export function guideUnavailable(): string {
  return layout('/guide', 'Guide workspace', heading('Guide workspace', 'Administrator sign-in is not configured in this preview.', 'PRIVATE WORKSPACE') + `<section class="container public-bottom"><div class="guide-empty"><h2>Sign-in unavailable.</h2><p>The protected workspace requires the approved administrator identities before it can open.</p>${button('/', 'Return home')}</div></section>`);
}
