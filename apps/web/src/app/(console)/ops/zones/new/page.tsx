'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { AddCityArea } from '@/components/console/areas/AddCityArea';
import { PageHead } from '@/components/console/kit/ListBits';
import { Empty } from '@/components/console/ui';
import { useAdminAccess } from '@/lib/adminScope';
import { api } from '@/lib/api';
import { canDraftZones, type Zone } from '@/lib/zones';

export default function AddServiceAreaPage() {
  const may = canDraftZones(useAdminAccess());
  const [zones, setZones] = useState<Zone[]>([]);
  // The areas already there are drawn faintly behind the new one; without them the flow still works.
  useEffect(() => {
    let live = true;
    api.get<Zone[] | { results?: Zone[] }>('/pricing/admin/zones/')
      .then((r) => { if (live) setZones(Array.isArray(r) ? r : r?.results ?? []); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);

  return (
    <>
      <p className="ops-record-page__back"><Link href="/ops/zones">All service areas</Link></p>
      <PageHead title="Add service area" summary="Pick where. The boundary loads from the map; the rest is worked out." />
      {may ? <AddCityArea zones={zones} /> : <Empty title="You cannot add areas" detail="Adding an area needs the zone.write capability." />}
    </>
  );
}
