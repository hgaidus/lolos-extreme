#!/usr/bin/env node
// Read-only health check of the trip <-> photo album relationship. Exits 1 if
// anything is wrong. Run after a content pull, from modern-app:
//   node scripts/check-albums.mjs
// Point it at another copy of the content with EXPORTED_CONTENT_DATA_DIR.
import { readDataset } from '../src/lib/adminStore.js';
import { findTripAlbum } from '../src/lib/adminPhotos.js';

const albums = readDataset('albums');
const trips = readDataset('trips');
const stops = readDataset('stops');
const photos = readDataset('photos');
const visible = albums.filter((a) => a.published !== false);
const tripOfStop = new Map(stops.map((s) => [String(s.nid), String(s.parent_trip_nid)]));
const tripOfPhoto = new Map(photos.map((p) => [String(p.image_nid), tripOfStop.get(String(p.trip_stop_nid))]));
const held = (album, nid) => (album.images || []).filter((i) => tripOfPhoto.get(String(i.image_nid)) === nid).length;
const problems = [];

for (const key of ['tid', 'slug', 'title']) {
  const seen = new Set();
  for (const a of visible) {
    const v = String(a[key]).trim().toLowerCase();
    if (seen.has(v)) problems.push(`two visible albums share the ${key} "${a[key]}"`);
    seen.add(v);
  }
}

for (const trip of trips) {
  const nid = String(trip.nid);
  const name = `${trip.title.trim()} (trip ${nid})`;
  const holding = albums.map((a) => [a, held(a, nid)]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  const own = findTripAlbum(albums, trip);
  if (!own) {
    if (holding.length) problems.push(`${name}: no album of its own, but its photos are in "${holding[0][0].title}"`);
    continue;
  }
  if (!(own.trip_nids || []).map(String).includes(nid)) {
    problems.push(`${name}: album "${own.title}" is matched by name only, not linked`);
  }
  // The signature of the 2016 failure: the trip's album is not the one that
  // holds its photos.
  if (holding.length && held(own, nid) < holding[0][1]) {
    problems.push(`${name}: album "${own.title}" holds ${held(own, nid)} of its photos, "${holding[0][0].title}" holds ${holding[0][1]}`);
  }
  const linked = albums.filter((a) => (a.trip_nids || []).map(String).includes(nid));
  if (linked.length > 1) problems.push(`${name}: linked to ${linked.length} albums`);
}

if (problems.length) {
  console.log(`${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
  process.exitCode = 1;
} else {
  console.log(`OK: ${albums.length} albums, ${trips.length} trips, no problems.`);
}
