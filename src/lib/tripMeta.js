// Explicit .js extensions so plain node scripts (backfill, checks) can import
// this module too — same compat note as adminStore.js.
import { readDataset } from './adminStore.js';
import { isPublished } from './publishState.js';
import { makeVersioned, getDataVersion } from './dataVersion.js';
import { toSiteDateInput } from './siteDates.js';

// Server-only derivation of everything src/data/menuTrips.js, tripIndex.js,
// and tripMaps.js used to hardcode, now read from the trip records themselves
// (backfilled by scripts/backfill-trip-meta.mjs, asserted byte-equal).
//
// Ordering is by DATE: menus newest-first, the index oldest-first, on the day
// each trip started. menu_order / index_order (spaced by 10, assigned at
// creation by computeInsertOrders) only break ties between trips that started
// the same day.
//
// It used to be those stored numbers alone, and they were assigned by year:
// a new trip went after every existing trip of its year, so one that started
// in August was listed below one from April. Sorting on the date itself also
// means correcting a trip's dates moves it, with nothing to re-slot by hand.
// Checked before switching: the stored index order was already exactly date
// order in every region, and the menus differed only where they were wrong
// (2019's six West Coast trips ran oldest-first, and one 2017 trip sat below
// a 2016 one).

export const REGIONS = ['crossCountry', 'eastCoast', 'westCoast', 'international'];

// The day a trip started, as YYYY-MM-DD: its own start date, else its first
// published stop, else the end of its year — a trip with neither is one just
// created, which belongs at the newest end of its year.
function tripStartDay(trip, firstArrival) {
  if (trip.start_date) return trip.start_date;
  const ts = firstArrival.get(String(trip.nid));
  if (ts) return toSiteDateInput(ts);
  return `${String(parseTripYear(trip)).padStart(4, '0')}-12-31`;
}

const cache = makeVersioned(() => {
  const all = readDataset('trips');
  const firstArrival = new Map();
  for (const s of readDataset('stops')) {
    if (!isPublished(s)) continue;
    const ts = Number(s.arrival_date) || Number(s.created) || 0;
    const key = String(s.parent_trip_nid);
    if (ts && (!firstArrival.has(key) || ts < firstArrival.get(key))) firstArrival.set(key, ts);
  }
  const startDay = new Map(all.map((t) => [t.nid, tripStartDay(t, firstArrival)]));
  const trips = all.filter((t) => isPublished(t));
  // Drafts included: a draft is still rendered for whoever is signed in, and
  // looking its region up among published trips only made every draft claim to
  // be a Cross Country trip until the moment it was published.
  const bySlug = new Map(all.map((t) => [t.slug, t]));

  const menus = { crossCountry: [], eastCoast: [], westCoast: [], international: [] };
  for (const t of trips) {
    if (t.region === undefined || t.menu_order === undefined) continue;
    menus[t.region]?.push(t);
  }
  for (const region of Object.keys(menus)) {
    menus[region] = menus[region]
      .sort((a, b) => startDay.get(b.nid).localeCompare(startDay.get(a.nid)) || a.menu_order - b.menu_order)
      .map((t) => {
        const item = { title: t.menu_label, href: `/${t.slug}` };
        if (t.menu_hover) item.hover = t.menu_hover;
        return item;
      });
  }

  return { trips, bySlug, menus, startDay };
}, getDataVersion);

/** Nav dropdown groups — same shape menuTrips.js exported: {title, href, hover?}[] per region. */
export function getMenuGroups() {
  return cache.get().menus;
}

// New trips may not have a hand-written index_desc yet — fall back to the
// trip's published stop titles, the same style the hand-curated entries use.
const stopTitlesCache = makeVersioned(() => {
  const byTrip = new Map();
  for (const s of readDataset('stops')) {
    if (!isPublished(s)) continue;
    const key = String(s.parent_trip_nid);
    if (!byTrip.has(key)) byTrip.set(key, []);
    byTrip.get(key).push(s.title);
  }
  return byTrip;
}, getDataVersion);

/** Trip-index groups — same shape tripIndex.js exported: {href, title, desc}[] per region. */
export function getTripIndexGroups() {
  const { trips, startDay } = cache.get();
  const groups = { crossCountry: [], eastCoast: [], westCoast: [], international: [] };
  for (const t of trips) {
    if (t.index_order === undefined) continue;
    groups[t.index_group || t.region]?.push(t);
  }
  const stopTitles = stopTitlesCache.get();
  for (const g of Object.keys(groups)) {
    groups[g] = groups[g]
      .sort((a, b) => startDay.get(a.nid).localeCompare(startDay.get(b.nid)) || a.index_order - b.index_order)
      .map((t) => ({
        nid: t.nid,
        href: `/${t.slug}`,
        title: t.index_title || t.title,
        desc: t.index_desc ?? (stopTitles.get(String(t.nid)) || []).join(', '),
      }));
  }
  return groups;
}

/** Region key for a trip slug; unknown slugs keep today's crossCountry fallback. */
export function getRegionBySlug(slug) {
  const trip = cache.get().bySlug.get((slug || '').replace(/^\//, ''));
  return trip?.region || 'crossCountry';
}

// Every trip record now stores its author explicitly — 99 were backfilled to
// "Lolo" on 2026-08-23, which is exactly what the old `|| 'Lolo'` default had
// been displaying. That was checked against stop-level authorship first: the
// field had only ever been set when the author was NOT Lolo (Tommy, Andrew,
// Herb), and 98 of the 99 unset trips had stops written overwhelmingly by her.
//
// No default here any more. A missing author renders no byline rather than
// quietly asserting one, so a page can never claim something the data does not
// actually say.
export function getTripAuthor(trip) {
  return trip?.author || '';
}

export function getTripMapImage(trip) {
  return trip?.map_image ?? null;
}

// "YYYY ..." title convention is the fallback for the handful of legacy
// records whose year field was abused as free text.
export function parseTripYear(trip) {
  const y = Number(trip?.year);
  if (Number.isFinite(y) && y > 1900 && y < 2100) return y;
  const m = String(trip?.title || '').match(/\b(19|20)\d\d\b/);
  return m ? Number(m[0]) : 0;
}

/**
 * Where a NEW trip of `year` slots into a region: menus run newest-first,
 * the index oldest-first. Returns explicit {menu_order, index_order} midway
 * between the neighbors (orders are spaced by 10, so midpoints stay integral
 * for a long time; ties append after the same year's existing trips).
 */
export function computeInsertOrders(region, year) {
  const all = readDataset('trips'); // drafts included — a draft still owns its slot
  const inRegion = all
    .filter((t) => t.region === region && t.menu_order !== undefined)
    .sort((a, b) => a.menu_order - b.menu_order);
  const inIndex = all
    .filter((t) => (t.index_group || t.region) === region && t.index_order !== undefined)
    .sort((a, b) => a.index_order - b.index_order);

  const between = (before, after) => {
    if (before === null && after === null) return 0;
    if (before === null) return after - 10;
    if (after === null) return before + 10;
    return Math.floor((before + after) / 2);
  };

  // Menu: newest first — insert before the first strictly-older trip.
  let mi = inRegion.findIndex((t) => parseTripYear(t) < year);
  if (mi === -1) mi = inRegion.length;
  const menu_order = between(
    mi > 0 ? inRegion[mi - 1].menu_order : null,
    mi < inRegion.length ? inRegion[mi].menu_order : null
  );

  // Index: oldest first — insert after the last trip of the same or older year.
  let ii = inIndex.findIndex((t) => parseTripYear(t) > year);
  if (ii === -1) ii = inIndex.length;
  const index_order = between(
    ii > 0 ? inIndex[ii - 1].index_order : null,
    ii < inIndex.length ? inIndex[ii].index_order : null
  );

  return { menu_order, index_order };
}
