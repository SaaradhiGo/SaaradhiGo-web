import type { ReactNode } from 'react';
import { FleetNav } from '@/components/console/fleet/parts';

export default function FleetLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <FleetNav />
      {children}
    </>
  );
}
