'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { AddSpecialArea } from '@/components/console/areas/AddSpecialArea';
import { serverMessage } from '@/components/console/areas/parts';
import { PageHead } from '@/components/console/kit/ListBits';
import { Empty, ErrorState, Skeleton } from '@/components/console/ui';
import { useAdminAccess } from '@/lib/adminScope';
import { api } from '@/lib/api';
import { canDraftZones, type Zone } from '@/lib/zones';

export default function AddSpecialAreaPage() {
  const { id } = useParams<{ id: string }>();
  const may = canDraftZones(useAdminAccess());
  const [zone, setZone] = useState<Zone | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    api.get<Zone>(`/pricing/admin/zones/${id}/`)
      .then((z) => { if (live) setZone(z); })
      .catch((err) => { if (live) setError(serverMessage(err, 'We could not load this area.')); });
    return () => { live = false; };
  }, [id, tries]);

  return (
    <>
      <p className="ops-record-page__back"><Link href="/ops/zones">All service areas</Link></p>
      <PageHead
        title={zone ? `${zone.name} · Add special area` : 'Add special area'}
        summary={zone ? `A place inside ${zone.name} where its own charges apply (airport fee and similar, set on fare cards).` : undefined}
      />
      {!may ? <Empty title="You cannot add areas" detail="Adding an area needs the zone.write capability." />
        : error ? <ErrorState title="The area could not be loaded" detail={error} onRetry={() => setTries((n) => n + 1)} />
          : !zone ? <div className="ops-skel-rows" aria-busy="true"><span className="sr-only">Loading</span><Skeleton kind="row" count={4} /></div>
            : <AddSpecialArea parent={zone} />}
    </>
  );
}
