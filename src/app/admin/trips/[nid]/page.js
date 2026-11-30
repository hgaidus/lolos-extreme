import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTrip, getStopsForTrip, getDistinctAuthors } from '@/lib/adminData';
import { currentUserName } from '@/lib/adminSession';
import { getRouteMapInput } from '@/lib/routeMapInput';
import TripEditForm from './TripEditForm';
import RouteMapSection from './RouteMapSection';
import { ViewSiteTarget } from '../../ViewSiteContext';
import { isPublished } from '@/lib/publishState';

export default async function AdminTripEditPage({ params }) {
  const { nid } = await params;
  const trip = getTrip(nid);
  if (!trip) notFound();

  const authors = Array.from(new Set([...getDistinctAuthors(), await currentUserName()].filter(Boolean)));
  const when = (s) => Number(s.arrival_date) || Number(s.created) || 0;
  const tripStops = getStopsForTrip(nid);
  // What the Trip Index shows when the index description is blank — same
  // published stops, same order as getTripIndexGroups.
  const autoIndexDesc = tripStops.filter(isPublished).map((s) => s.title).join(', ');
  const stops = [...tripStops].sort((a, b) => when(a) - when(b));
  const mapInput = getRouteMapInput(nid);

  return (
    <div>
      <Link href="/admin" className="text-sm text-blue-700 hover:underline">
        &larr; All trips
      </Link>
      <ViewSiteTarget href={`/${trip.slug}`} label="View this trip" />
      <h1 className="text-2xl font-bold mt-2 mb-4 text-gray-800">{trip.title}</h1>

      <TripEditForm trip={trip} authors={authors} autoIndexDesc={autoIndexDesc} />

      <RouteMapSection
        trip={mapInput.trip}
        stops={mapInput.stops}
        startDay={mapInput.startDay}
        previousMaps={mapInput.previousMaps}
      />

      <div className="mt-8">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold text-gray-800">Stops ({stops.length})</h2>
          <Link
            href={`/admin/trips/${trip.nid}/stops/new`}
            className="bg-green-600 text-white rounded px-3 py-1.5 text-sm font-semibold"
          >
            + Add Stop
          </Link>
        </div>
        <ul className="bg-white rounded-lg shadow divide-y divide-gray-200">
          {stops.map((stop) => (
            <li key={stop.nid}>
              <Link
                href={`/admin/trips/${trip.nid}/stops/${stop.nid}`}
                className="flex items-center justify-between px-4 py-3 hover:bg-gray-50"
              >
                <span className="font-medium text-gray-800">
                  {stop.title}
                  {stop.published === false && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 align-middle">
                      Draft
                    </span>
                  )}
                </span>
                <span className="text-sm text-gray-400">{stop.state}</span>
              </Link>
            </li>
          ))}
          {stops.length === 0 && (
            <li className="px-4 py-3 text-sm text-gray-400">No stops yet.</li>
          )}
        </ul>
      </div>
    </div>
  );
}
