'use client';

import { useState } from 'react';
import { REGION_OPTIONS } from '@/lib/regionOptions';
import EditorPane from '../../EditorPane';
import AuthorSelect from '../../AuthorSelect';
import SavedNote from '../../SavedNote';

export default function TripEditForm({ trip, authors = [], autoIndexDesc = '' }) {
  const [title, setTitle] = useState(trip.title || '');
  const [startDate, setStartDate] = useState(trip.start_date || '');
  const [endDate, setEndDate] = useState(trip.end_date || '');
  const [author, setAuthor] = useState(trip.author || '');
  const [region, setRegion] = useState(trip.region || '');
  const [menuLabel, setMenuLabel] = useState(trip.menu_label || '');
  const [menuHover, setMenuHover] = useState(trip.menu_hover || '');
  const [indexTitle, setIndexTitle] = useState(trip.index_title || '');
  const [indexDesc, setIndexDesc] = useState(trip.index_desc || '');
  const onIndex = trip.index_order !== undefined;
  const [travelogue, setTravelogue] = useState(trip.travelogue || '');
  const [published, setPublished] = useState(trip.published !== false);
  const [status, setStatus] = useState(null); // 'saving' | 'saved' | 'error' | 'invalid'
  const [savedGit, setSavedGit] = useState(null); // git status of the last successful save
  const [gitWarning, setGitWarning] = useState('');
  const [gitError, setGitError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  async function handleSubmit(e) {
    e.preventDefault();
    setStatus('saving');
    setGitWarning('');
    setGitError('');
    setFieldErrors({});
    try {
      const res = await fetch(`/api/admin/trips/${trip.nid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title, author, travelogue, published,
          start_date: startDate, end_date: endDate,
          // Only when it actually changed: moving a trip re-slots it in the
          // menu and index, which an ordinary save must never do.
          ...(region && region !== trip.region ? { region } : {}),
          // Menu fields only ride along when the trip has them (all trips do
          // post-backfill, but stay safe for any hand-made record).
          ...(menuLabel ? { menu_label: menuLabel, menu_hover: menuHover || title } : {}),
          // Blank is a real value here: the server removes the field and the
          // Trip Index falls back to the title / the stop names.
          ...(onIndex ? { index_title: indexTitle, index_desc: indexDesc } : {}),
        }),
      });
      if (res.status === 400) {
        const data = await res.json();
        setFieldErrors(data.fields || {});
        setStatus('invalid');
        return;
      }
      if (!res.ok) {
        setStatus('error');
        return;
      }
      const data = await res.json();
      const gitStatus = data.git?.status;
      if (gitStatus === 'commit_failed') {
        setGitError('Saved to disk but NOT committed to git — the change is unversioned. Stop and investigate before further edits.');
      } else if (gitStatus === 'push_failed') {
        setGitWarning('Saved, but not yet backed up to GitHub (push failed). The edit is safe on disk.');
      }
      setSavedGit(gitStatus);
      setStatus('saved');
    } catch (err) {
      setStatus('error');
    }
  }

  const fieldError = (name) =>
    fieldErrors[name] ? <p className="text-red-600 text-xs mt-1">{fieldErrors[name]}</p> : null;

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-lg shadow p-6 space-y-4">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">Title</label>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full border border-gray-300 rounded px-3 py-2"
        />
        {fieldError('title')}
      </div>
      <div className="grid grid-cols-3 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Trip dates</label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="Trip start date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="border border-gray-300 rounded px-3 py-2"
            />
            <span className="text-sm text-gray-500">to</span>
            <input
              type="date"
              aria-label="Trip end date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              className="border border-gray-300 rounded px-3 py-2"
            />
          </div>
          <p className="text-xs text-gray-400 mt-1">Shown on the trip page. Left blank, the page works them out from the stops: first arrival to the last night stayed.</p>
          {fieldError('start_date')}
          {fieldError('end_date')}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Trip type</label>
          <select
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className="w-full border border-gray-300 rounded px-3 py-2"
          >
            {!region && <option value="" disabled>Choose one…</option>}
            {REGION_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          <p className="text-xs text-gray-500 mt-1">Which menu and index section lists the trip.</p>
          {fieldError('region')}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Author</label>
          <AuthorSelect value={author} onChange={setAuthor} authors={authors} />
          <p className="text-xs text-gray-500 mt-1">Shown as "by ..." on the trip overview.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Menu label</label>
          <input
            value={menuLabel}
            onChange={(e) => setMenuLabel(e.target.value)}
            className="w-full border border-gray-300 rounded px-3 py-2"
          />
          <p className={`text-xs mt-1 ${menuLabel.length > 22 ? 'text-amber-700' : 'text-gray-400'}`}>
            Shown in the nav dropdown — {menuLabel.length}/22 characters is comfortable.
          </p>
          {fieldError('menu_label')}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Menu hover text</label>
          <input
            value={menuHover}
            onChange={(e) => setMenuHover(e.target.value)}
            placeholder={title || 'Defaults to the title'}
            className="w-full border border-gray-300 rounded px-3 py-2"
          />
        </div>
      </div>
      {onIndex && (
        <fieldset className="border border-gray-200 rounded p-4 space-y-3">
          <legend className="px-1 text-sm font-medium text-gray-700">
            Trip Index entry{' '}
            <a href="/trip-index" target="_blank" rel="noopener" className="font-normal text-blue-600 hover:underline">
              (view the Trip Index)
            </a>
          </legend>
          <div>
            <label htmlFor="trip-index-title" className="block text-sm font-medium text-gray-700 mb-1">Index title</label>
            <input
              id="trip-index-title"
              value={indexTitle}
              onChange={(e) => setIndexTitle(e.target.value)}
              placeholder={title || 'Defaults to the title'}
              className="w-full border border-gray-300 rounded px-3 py-2"
            />
            <p className="text-xs text-gray-400 mt-1">The link text on the Trip Index, e.g. "2025 - Burning Man". Left blank, the trip title is used.</p>
            {fieldError('index_title')}
          </div>
          <div>
            <label htmlFor="trip-index-desc" className="block text-sm font-medium text-gray-700 mb-1">Index description</label>
            <textarea
              id="trip-index-desc"
              value={indexDesc}
              onChange={(e) => setIndexDesc(e.target.value)}
              rows={3}
              placeholder={autoIndexDesc ? `Left blank, the index shows: ${autoIndexDesc}` : 'Left blank, the index lists the trip’s stops.'}
              className="w-full border border-gray-300 rounded px-3 py-2"
            />
            <p className="text-xs text-gray-400 mt-1">The line under the link. Left blank, the index lists the trip's stop names, and keeps up as stops are added.</p>
            {fieldError('index_desc')}
          </div>
        </fieldset>
      )}
      <EditorPane
        label="Travelogue"
        value={travelogue}
        onChange={setTravelogue}
        previewType="trip"
        tripNid={trip.nid}
        rows={40}
      />
      <div className="flex items-start gap-2 border-t border-gray-100 pt-4">
        <input
          id="trip-published"
          type="checkbox"
          checked={published}
          onChange={(e) => setPublished(e.target.checked)}
          className="mt-1 h-4 w-4"
        />
        <label htmlFor="trip-published" className="text-sm text-gray-700">
          <span className="font-medium">Published</span> — visible to the public.
          {!published && (
            <span className="block text-xs text-amber-700 mt-0.5">
              Draft: only you (logged in) can view this trip at its URL; it stays out of
              region listings, search, and the sitemap until published. (Its stops keep
              their own individual flags.)
            </span>
          )}
        </label>
      </div>

      <div className="text-xs text-gray-400">
        Slug: <code>{trip.slug}</code> (not editable) &middot; nid {trip.nid}
      </div>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={status === 'saving'}
          className="bg-blue-600 text-white rounded px-4 py-2 font-semibold disabled:opacity-50"
        >
          {status === 'saving' ? 'Saving…' : 'Save'}
        </button>
        {status === 'saved' && (
          <SavedNote gitStatus={savedGit} viewHref={trip?.slug ? `/${trip.slug}` : null} />
        )}
        {status === 'error' && <span className="text-red-600 text-sm">Save failed</span>}
        {status === 'invalid' && <span className="text-red-600 text-sm">Not saved — fix the highlighted fields.</span>}
      </div>
      {gitWarning && <p className="text-amber-700 text-sm">{gitWarning}</p>}
      {gitError && (
        <p className="text-red-700 text-sm font-semibold bg-red-50 border border-red-200 rounded px-3 py-2">
          {gitError}
        </p>
      )}
    </form>
  );
}
