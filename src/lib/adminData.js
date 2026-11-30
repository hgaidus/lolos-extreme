import { execFile } from 'child_process';
import { promisify } from 'util';
import { DATA_DIR, UPLOADS_DIR } from './dataPaths';
import {
  readDataset,
  writeDataset,
  allocateNid,
  slugify,
  ensureUniqueSlug,
  allContentSlugs,
} from './adminStore';
import { computeInsertOrders, parseTripYear } from './tripMeta';

// Facade over adminStore: keeps the exported API the routes/pages already use,
// while reads/writes/nid-allocation go through the shared write layer (per-file
// indent preservation, atomic writes, namespace-wide nid allocation).

const execFileAsync = promisify(execFile);

// Newest first — the trips you're working on are the recent ones. Ties (and
// records whose year field is unparseable) fall back to creation date.
export function getTrips() {
  return readDataset('trips').sort(
    (a, b) =>
      Number(b.year || 0) - Number(a.year || 0) ||
      Number(b.created || 0) - Number(a.created || 0)
  );
}

export function getTrip(nid) {
  return readDataset('trips').find((t) => String(t.nid) === String(nid)) || null;
}

// `published` is a nullable flag: absence = published (the pristine legacy
// shape all 4,457 existing records have), false = draft. Republishing DELETES
// the field rather than storing true, so a record only carries it while it is
// actually a draft — mirroring updatePhotoRecord in adminPhotos.js.
function applyPublished(record, published) {
  if (published === false) record.published = false;
  else if (published === true) delete record.published;
}

export function updateTrip(nid, fields) {
  const trips = readDataset('trips');
  const idx = trips.findIndex((t) => String(t.nid) === String(nid));
  if (idx === -1) throw new Error(`Trip nid ${nid} not found`);

  const { published, ...rest } = fields;
  const updated = { ...trips[idx], ...rest };
  // Trip dates are optional — the 102 migrated trips have none and show their
  // first and last stop dates instead — so a cleared date is removed rather
  // than stored as ''. A start date carries the trip's year with it.
  // Switching a trip's overview map never loses the old one: its address goes
  // to the front of map_history, so the editor can offer to put it back. This
  // is the only record of which hand-made map a trip originally had. An entry
  // that becomes the current map again leaves the history while it is current.
  if ('map_image' in rest && (rest.map_image || '') !== (trips[idx].map_image || '')) {
    const was = trips[idx].map_image || '';
    const kept = (Array.isArray(trips[idx].map_history) ? trips[idx].map_history : [])
      .filter((u) => u && u !== was && u !== rest.map_image);
    updated.map_history = was ? [was, ...kept] : kept;
    if (!updated.map_history.length) delete updated.map_history;
  }
  // A blanked index entry is removed, not stored as '', so the Trip Index falls
  // back to the trip title and to the trip's stop titles respectively.
  for (const key of ['start_date', 'end_date', 'map_image', 'index_title', 'index_desc']) {
    if (updated[key] === '') delete updated[key];
  }
  if (updated.drive_home === null) delete updated.drive_home;
  if (rest.start_date) updated.year = rest.start_date.slice(0, 4);
  // Moving a trip to another region gives it a new slot there, by year, the
  // same way a new trip gets one — its old order numbers mean nothing in the
  // other region's sequence. index_group (a legacy override that listed a trip
  // under a different index section than its menu) is dropped so the index
  // follows the region just chosen.
  if (rest.region && rest.region !== trips[idx].region) {
    Object.assign(updated, computeInsertOrders(rest.region, parseTripYear(updated)));
    delete updated.index_group;
  }
  applyPublished(updated, published);
  updated.body = updated.travelogue;
  trips[idx] = updated;

  writeDataset('trips', trips);
  return updated;
}

// New trips are born as drafts and slot into the nav menu and trip index by
// year (computeInsertOrders): newest-first in menus, oldest-first in the
// index. index_desc is deliberately NOT set — the trip-index description
// auto-derives from the trip's stop titles and grows as stops are added.
export function createTrip(fields) {
  const trips = readDataset('trips');
  const nid = allocateNid();
  const slug = ensureUniqueSlug(slugify(fields.title || 'new-trip'), allContentSlugs());
  const year = String(fields.year);
  const { menu_order, index_order } = computeInsertOrders(fields.region, Number(year));

  const newTrip = {
    nid,
    title: fields.title,
    slug,
    year,
    created: Math.floor(Date.now() / 1000),
    summary: '3',
    travelogue: fields.travelogue || '',
    body: fields.travelogue || '',
    region: fields.region,
    menu_label: fields.menu_label,
    menu_hover: fields.menu_hover || fields.title,
    menu_order,
    index_title: fields.title,
    index_order,
    published: false,
  };
  if (fields.author) newTrip.author = fields.author;
  if (fields.start_date) newTrip.start_date = fields.start_date;
  if (fields.end_date) newTrip.end_date = fields.end_date;
  if (fields.map_image) newTrip.map_image = fields.map_image;

  trips.push(newTrip);
  writeDataset('trips', trips);
  return newTrip;
}

export function getStop(nid) {
  return readDataset('stops').find((s) => String(s.nid) === String(nid)) || null;
}

export function getStopsForTrip(tripNid) {
  return readDataset('stops').filter((s) => String(s.parent_trip_nid) === String(tripNid));
}

// exact 20 values confirmed present across stops.json; category_listing pages
// match on this string exactly, so the CMS constrains new/edited stops to
// this fixed set rather than allowing free text.
export const STOP_CATEGORIES = [
  'Amusement Park', 'BLM/National Forest', 'Base Camp', 'Canadian National Park',
  'City/County Park', 'City/Village', 'Commercial Campground', 'Driving Break',
  'Landmark', 'Museum', 'National Park', 'Natural Beauty', 'Navajo Land',
  'Novelty', 'Provincial Park', 'Scenic Drive', 'Ski Area', 'State Park',
  'Stopover', 'Store', 'Truck Stop',
];

export function getDistinctStates() {
  const stops = readDataset('stops');
  return Array.from(new Set(stops.map((s) => s.state).filter(Boolean))).sort();
}

// Spans every type that carries an author, not just stops. Trips now store one
// on all 102 records and standalone pages can too, so a name used only on a
// trip still appears as a suggestion when editing a stop — which is what keeps
// Tommy and Andrew selectable rather than something you have to remember to
// type exactly.
export function getDistinctAuthors() {
  const names = [
    ...readDataset('stops').map((s) => s.author),
    ...readDataset('trips').map((t) => t.author),
    ...readDataset('pages').map((p) => p.author),
  ];
  return Array.from(new Set(names.filter(Boolean).map((n) => String(n).trim()))).sort();
}

export function updateStop(nid, fields) {
  const stops = readDataset('stops');
  const idx = stops.findIndex((s) => String(s.nid) === String(nid));
  if (idx === -1) throw new Error(`Stop nid ${nid} not found`);

  const { published, ...rest } = fields;
  const updated = { ...stops[idx], ...rest };
  // No position is stored as no keys at all, as it is on the 66 stops that
  // never had one — not as nulls.
  for (const key of ['lat', 'lng']) {
    if (updated[key] === null) delete updated[key];
  }
  // Driving is the unstated default on all 870-odd existing stops; only a
  // flight or a ferry is worth recording.
  if (updated.arrived_by === 'drive') delete updated.arrived_by;
  applyPublished(updated, published);
  updated.body = updated.description || updated.travelogue;
  stops[idx] = updated;

  writeDataset('stops', stops);
  return updated;
}

export function createStop(parentTripNid, fields) {
  const trips = readDataset('trips');
  const stops = readDataset('stops');

  const parentTrip = trips.find((t) => String(t.nid) === String(parentTripNid));
  if (!parentTrip) throw new Error(`Parent trip nid ${parentTripNid} not found`);

  const slug = ensureUniqueSlug(slugify(fields.title || 'new-stop'), allContentSlugs());
  const nid = allocateNid();

  const newStop = {
    nid,
    vid: nid,
    title: fields.title || '',
    slug,
    parent_trip_nid: String(parentTripNid),
    description: fields.description || '',
    travelogue: fields.travelogue || '',
    body: fields.description || fields.travelogue || '',
    miles: fields.miles ?? 0,
    hours: fields.hours ?? 0,
    nights: fields.nights ?? 0,
    arrival_date: fields.arrival_date ?? Math.floor(Date.now() / 1000),
    created: Math.floor(Date.now() / 1000),
    author: fields.author || '',
    state: fields.state || '',
    category: fields.category || '',
  };
  if (fields.lat != null && fields.lng != null) {
    newStop.lat = fields.lat;
    newStop.lng = fields.lng;
  }
  if (fields.arrived_by && fields.arrived_by !== 'drive') newStop.arrived_by = fields.arrived_by;
  // The create form defaults new stops to draft; without this the flag was
  // silently dropped and "drafts" went straight to the live site.
  applyPublished(newStop, fields.published);

  stops.push(newStop);
  writeDataset('stops', stops);
  return newStop;
}

// Runs from within DATA_DIR, which is its own git repo (local + production
// server both wired to the hgaidus/lolos-extreme-content remote). The file
// write has already succeeded by the time this runs and is never rolled back;
// `status` tells the caller how much of the versioning pipeline followed:
//   'pushed'            committed and on GitHub
//   'push_failed'       committed locally, GitHub push failed (amber: backup
//                       deferred; the next successful push carries it)
//   'commit_failed'     the edit is on disk but NOT in git at all (red: the
//                       change is unversioned — investigate before continuing)
//   'nothing_to_commit' a no-op edit
async function gitCommitAndPush(cwd, message) {
  const opts = { cwd };
  try {
    await execFileAsync('git', ['add', '-A'], opts);
    try {
      await execFileAsync('git', ['commit', '-m', message], opts);
    } catch (err) {
      if (!/nothing to commit/i.test(err.stdout || err.message || '')) throw err;
      return { status: 'nothing_to_commit', committed: false, pushed: false };
    }
    try {
      await execFileAsync('git', ['push'], opts);
      return { status: 'pushed', committed: true, pushed: true };
    } catch (pushErr) {
      return { status: 'push_failed', committed: true, pushed: false, pushError: pushErr.message };
    }
  } catch (err) {
    return { status: 'commit_failed', committed: false, pushed: false, error: err.message };
  }
}

export async function commitAndPush(message) {
  return gitCommitAndPush(DATA_DIR, message);
}

// The uploads directory is its own git repo (hgaidus/lolos-photo-uploads);
// pushing each uploaded binary is what gives new photos an off-site copy
// within seconds of upload.
export async function commitAndPushUploads(message) {
  return gitCommitAndPush(UPLOADS_DIR, message);
}
