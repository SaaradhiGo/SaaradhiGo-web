'use client';

import { useMemo, useState } from 'react';
import { rosterMatches, type RosterRow } from '@/lib/liveOps';
import { classWord } from '@/lib/pricingWords';

const STATUS_WORDS: Record<string, string> = { online: 'Online', on_trip: 'On a trip', offline: 'Offline' };

/**
 * Round 19: the drivers on the map, beside it: name, vehicle (plate, type) and status, with a
 * search by name or plate. Picking a row selects that driver's dot. Names and plates come
 * masked from the server for roles without personal-data access.
 */
export function DriverRoster({ rows, error, selectedId, onPick }: {
  rows: RosterRow[];
  error: string | null;
  selectedId: number | null;
  onPick: (driverId: number) => void;
}) {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => rows.filter((r) => rosterMatches(r, query)), [rows, query]);
  return (
    <section className="lo-roster" aria-label="Drivers on the map">
      <div className="lo-roster__head">
        <b>Drivers</b>
        <span className="lo-roster__count">{shown.length === rows.length ? rows.length : `${shown.length} of ${rows.length}`}</span>
      </div>
      <label className="lo-roster__search">
        <span className="sr-only">Search drivers by name or plate</span>
        <input
          type="search" className="ops-input" placeholder="Search name or plate" value={query}
          onChange={(e) => setQuery(e.target.value)} aria-label="Search drivers by name or plate"
        />
      </label>
      {error ? <p className="lo-note lo-note--warn" role="status">{error}</p> : null}
      <ul className="lo-roster__list">
        {shown.map((r) => (
          <li key={r.driver_id}>
            <button
              type="button" className="lo-roster__row" aria-pressed={selectedId === r.driver_id}
              aria-label={`Show ${r.name || 'this driver'} on the map`}
              onClick={() => onPick(r.driver_id)}
            >
              <span className={`lo-swatch lo-swatch--${r.status ?? 'online'}`} aria-hidden="true" />
              <span className="lo-roster__who">
                <span className="lo-roster__name">{r.name || 'Driver'}</span>
                <span className="lo-roster__car">{[r.plate, r.vehicle_type ? classWord(r.vehicle_type) : ''].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="lo-roster__status">{STATUS_WORDS[r.status ?? ''] ?? r.status}</span>
            </button>
          </li>
        ))}
        {shown.length === 0 ? <li className="lo-roster__empty">{rows.length ? 'No driver matches.' : 'No drivers on the map.'}</li> : null}
      </ul>
    </section>
  );
}
