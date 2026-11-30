'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/**
 * The Pricing pages share one sub-navigation. All open with `zone.read`
 * (the same capability), so it is drawn whole or not at all (the link rule).
 */
const TABS = [
  { href: '/ops/pricing/fare-cards', label: 'Fare cards' },
  { href: '/ops/pricing/fee-plans', label: 'Driver fee plans' },
  { href: '/ops/pricing/booking-fees', label: 'Booking fees' },
  { href: '/ops/pricing/trip-charges', label: 'Trip charges' },
  { href: '/ops/pricing/vehicle-classes', label: 'Vehicle classes' },
] as const;

export function PricingNav() {
  const pathname = usePathname() ?? '';
  const current = TABS.find((t) => pathname === t.href || pathname.startsWith(`${t.href}/`))?.href;
  return (
    <nav className="ops-subnav" aria-label="Pricing">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className="ops-subnav__link"
          aria-current={current === t.href ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
