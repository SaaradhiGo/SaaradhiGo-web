'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ComponentType } from 'react';
import { Logo } from '@/components/sg/Logo';
import { BrandWordmark } from './BrandWordmark';
import { EnvBadge } from '@/components/console/EnvBadge';
import { ChevronLeft, Close, Menu, PanelLeft } from '@/components/console/icons';

export type NavItem = {
  href: string;
  label: string;
  Icon: ComponentType<{ className?: string }>;
  /**
   * The permission(s) that open the page: any one of them. Hides the link;
   * the server refuses the page. Absent for a self-service page every
   * operator may open (Security: their own second factor).
   */
  need?: string | readonly string[];
  /** Which queue count sits beside it, if any. */
  countKey?: string;
  /** Red rather than gold when non-zero: things with a clock on them. */
  urgent?: boolean;
};

export type NavGroup = { label: string; items: NavItem[] };

/**
 * The noir rail.
 *
 * It stays black in BOTH themes, like the public site's nav: the brand sits
 * on noir and the work area changes around it. `sg-on-noir` is what makes
 * the mark gold and the controls legible there whatever the page theme.
 *
 * COLLAPSED, IT IS STILL THE SAME NAV. The labels go, the icons stay, each
 * link keeps its accessible name through `title` and `aria-label`, and the
 * counts shrink to a dot-with-a-number rather than vanishing -- an operator
 * who collapses the rail to make room for a table has not asked to stop
 * being told about an SOS.
 *
 * `nav[aria-label="Console"]` and `.ops__link` are read by
 * scripts/verify-scope.mjs; both stay.
 */
export function Sidebar({
  groups,
  counts,
  collapsed,
  onToggle,
  isCurrent,
  home = '/ops/settings/security',
}: {
  groups: NavGroup[];
  counts: Record<string, number | undefined>;
  collapsed: boolean;
  onToggle: () => void;
  isCurrent: (href: string) => boolean;
  /**
   * Where the brand mark goes: the first page this operator can open. Never
   * a fixed page (the Command Centre is not open to every role).
   */
  home?: string;
}) {
  // Phone width (CSS, under 900px): the nav sits behind a menu button; a new page closes it.
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => { setOpen(false); }, [pathname]);
  return (
    <aside className="ops__side sg-on-noir" aria-label="Sidebar" data-open={open ? 'true' : undefined}>
      {/* Named by its own text while that text is visible; only the
          collapsed rail, where the words are hidden, needs a label. */}
      {/* 14 Nov: named at every width; at phone width the CSS hides the words (axe link-name). */}
      <Link href={home} className="ops__brand" aria-label="SaaradhiGo Admin, home">
        <Logo variant="badge" />
        <span className="ops__wordmark">
          <BrandWordmark tag="Admin" />
        </span>
      </Link>

      {/* 18 Nov: on a phone the environment sits in the black bar, so the top bar fits one row. */}
      <span className="ops__side-env"><EnvBadge size="sm" /></span>

      <button
        type="button"
        className="ops__menu"
        aria-expanded={open}
        aria-controls="ops-nav"
        aria-label={open ? 'Close the menu' : 'Open the menu'}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <Close /> : <Menu />}
      </button>

      <nav aria-label="Console" className="ops__nav" id="ops-nav">
        {groups.map((group) => (
          <div className="ops__group" key={group.label} role="group" aria-label={group.label}>
            <div className="ops__group-label">{group.label}</div>
            {group.items.map((item) => {
              const count = item.countKey ? counts[item.countKey] : undefined;
              const has = typeof count === 'number' && count > 0;
              const name = has ? `${item.label}, ${count} waiting` : item.label;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="ops__link"
                  aria-current={isCurrent(item.href) ? 'page' : undefined}
                  aria-label={name}
                  title={collapsed ? name : undefined}
                >
                  <item.Icon />
                  <span className="ops__link-label">{item.label}</span>
                  {has && (
                    <span
                      className={`ops__count ${item.urgent ? 'ops__count--urgent' : ''}`}
                      aria-hidden={collapsed ? undefined : 'true'}
                      aria-label={collapsed ? undefined : `${count} waiting`}
                    >
                      {count}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <button
        type="button"
        className="ops__collapse"
        onClick={onToggle}
        aria-pressed={collapsed}
        aria-label={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}
        title={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}
      >
        {collapsed ? <PanelLeft /> : <ChevronLeft />}
        <span className="ops__link-label">Collapse</span>
      </button>
    </aside>
  );
}
