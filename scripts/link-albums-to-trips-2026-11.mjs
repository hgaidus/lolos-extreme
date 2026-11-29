#!/usr/bin/env node
// One-off, 2026-11-28: albums were tied to trips only by matching names, and
// most migrated albums are named differently from their trip. Saving a stop of
// "2016 Bringing the Boat West" therefore started a second album with one
// photo, beside the real one ("...Boat Home", 69 photos).
//
// 1. Record on every album the trip(s) it belongs to: for each trip, the album
//    holding the most of that trip's stop photos, else the one matching by name.
// 2. Give the real 2016 album the trip's title (its URL is unchanged) and hide
//    the one-photo duplicate. Nothing is removed.
//
// Run from modern-app:  node scripts/link-albums-to-trips-2026-11.mjs [--write]
// Idempotent. Point at another copy with EXPORTED_CONTENT_DATA_DIR.
import { readDataset, writeDataset } from '../src/lib/adminStore.js';

const write = process.argv.includes('--write');
const REAL = '206';
const STRAY = '296';
const TRIP = '5095';

const albums = readDataset('albums');
const trips = readDataset('trips');
const tripOfStop = new Map(readDataset('stops').map((s) => [String(s.nid), String(s.parent_trip_nid)]));
const tripOfPhoto = new Map(readDataset('photos').map((p) => [String(p.image_nid), tripOfStop.get(String(p.trip_stop_nid))]));
const held = (album, nid) => (album.images || []).filter((i) => tripOfPhoto.get(String(i.image_nid)) === nid).length;

const real = albums.find((a) => String(a.tid) === REAL);
const stray = albums.find((a) => String(a.tid) === STRAY);
const trip = trips.find((t) => String(t.nid) === TRIP);
if (!real || !stray || !trip) throw new Error('2016 albums or trip not found');
const inReal = new Set(real.images.map((i) => String(i.image_nid)));
if (!stray.images.every((i) => inReal.has(String(i.image_nid)))) {
  throw new Error('the duplicate holds a photo the real album does not; not hiding it');
}

let linked = 0;
for (const t of trips) {
  const nid = String(t.nid);
  if (albums.some((a) => (a.trip_nids || []).includes(nid))) continue;
  const candidates = albums.filter((a) => String(a.tid) !== STRAY);
  const byPhotos = candidates.map((a) => [a, held(a, nid)]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])[0];
  const album = byPhotos?.[0]
    || candidates.find((a) => a.slug === `photo-albums/${t.slug}`)
    || candidates.find((a) => a.title === t.title);
  if (!album) continue;
  album.trip_nids = [...(album.trip_nids || []), nid];
  linked += 1;
  console.log(`${t.title.trim()}  ->  ${album.title} (tid ${album.tid}, ${byPhotos ? `${byPhotos[1]} photos` : 'by name'})`);
}

real.title = trip.title;
stray.title = `${trip.title} (hidden duplicate)`;
stray.published = false;

console.log(`\n${linked} trips linked; album ${REAL} titled "${real.title}" (${real.images.length} photos); album ${STRAY} hidden.`);
console.log('albums linked to no trip:', albums.filter((a) => !a.trip_nids).map((a) => `${a.tid} ${a.title}`).join('; ') || 'none');
if (write) writeDataset('albums', albums);
else console.log('\ndry run - pass --write to apply');
