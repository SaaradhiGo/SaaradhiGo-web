'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CONSOLE_SESSION_ENDED, readOperator, readToken, signOutConsole,
} from '@/lib/api';
import { pollWhileVisible } from '@/lib/visiblePoll';
import {
  AdminAccess, can, fetchAdminAccess, isLockedOut,
} from '@/lib/adminScope';
import { NAV_GROUPS, homeFor, visibleGroups } from '@/components/console/navGroups';
import { canAny } from '@/lib/adminScope';
import { fetchInboxUnread, fetchQueueCounts } from '@/lib/consoleQueues';
import {
  readSidebarCollapsed, useTheme, writeSidebarCollapsed,
} from '@/lib/consolePrefs';
import { Sidebar } from '@/components/console/Sidebar';
import { landingFor } from '@/lib/landing';
import { SosBar } from '@/components/console/shell/SosBar';
import { TopBar } from '@/components/console/TopBar';
import { RecoveryLowBanner } from '@/components/console/RecoveryLowBanner';
import { ConsoleLegalLine } from '@/components/console/shell/ConsoleLegalLine';
import { PlaceBar } from '@/components/console/shell/PlaceBar';
import '@/styles/console.css';

/**
 * The console shell: a noir rail, a top bar, and the page.
 *
 * THE RAIL is `navGroups.ts`, filtered by what the operator holds (the link
 * rule: nothing is drawn that leads where they cannot go). See
 * lib/consoleLinks.ts and lib/adminScope.ts.
 *
 * THE COUNTS ARE ALLOWED TO BE UNKNOWN. A failed count renders as nothing,
 * never as a zero: "0 drivers awaiting review" is a sentence an operator
 * acts on, and it must never be the way a broken request looks.
 */
type Counts = Record<string, number | undefined>;

export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [counts, setCounts] = useState<Counts>({});
  const [inboxUnread, setInboxUnread] = useState<number | undefined>(undefined);
  const [theme, setTheme] = useTheme();
  const [collapsed, setCollapsed] = useState(false);

  // NOT `useState(readOperator())`. localStorage is unreadable during
  // server rendering, so the server emitted "Operator" and the client
  // immediately rendered the real name -- a hydration mismatch, which React
  // reports as minified error 418 on every console page. Read it after
  // mount instead, where the two sides agree.
  const [operator, setOperator] = useState<ReturnType<typeof readOperator>>(null);

  // What this operator holds. THREE STATES, NOT TWO. `undefined` means
  // "not asked yet", `null` means "asked and could not tell". They must
  // differ: counting the queues while the answer is still in flight asked
  // for every queue and collected a 403 per page load, because an unknown
  // permission is treated as allowed. So the badges wait, and only an
  // actual failure falls back to asking for everything.
  const [access, setAccess] = useState<AdminAccess | null | undefined>(undefined);

  useEffect(() => {
    if (!readToken()) router.replace('/ops/login');
    else setOperator(readOperator());
  }, [router, pathname]);

  useEffect(() => {
    setCollapsed(readSidebarCollapsed(operator?.email ?? null));
  }, [operator]);

  // The console's theme is the operator's choice; the <html> attribute has
  // to follow so native controls and the scrollbar agree with the page.
  // Put back to dark on the way out, which is what the public site expects.
  useEffect(() => {
    const root = document.documentElement;
    const before = root.getAttribute('data-theme');
    root.setAttribute('data-theme', theme);
    return () => { root.setAttribute('data-theme', before ?? 'light'); };
  }, [theme]);

  useEffect(() => {
    if (!readToken()) return;
    void fetchAdminAccess().then((a) => setAccess(a ?? null));
  }, [pathname]);

  // A request refused for its token: the session ended. Say so on the
  // sign-in page and remember where the operator was.
  useEffect(() => {
    const onEnded = () => {
      const next = pathname && pathname !== '/ops/login' ? `&next=${encodeURIComponent(pathname)}` : '';
      router.replace(`/ops/login?reason=expired${next}`);
    };
    window.addEventListener(CONSOLE_SESSION_ENDED, onEnded);
    return () => window.removeEventListener(CONSOLE_SESSION_ENDED, onEnded);
  }, [router, pathname]);

  /**
   * How much is waiting. Each is independent: one failing leaves the
   * others alone and leaves its own badge absent rather than zero.
   */
  const loadCounts = useCallback(() => {
    if (!readToken()) return;
    if (access === undefined) return;
    void fetchQueueCounts(access ?? null).then((c) => setCounts({
      drivers: c.driversAwaiting ?? undefined,
      withdrawals: c.withdrawalsPending ?? undefined,
      support: c.supportOpen ?? undefined,
      sos: c.sosOpen ?? undefined,
      approvals: c.approvalsWaiting ?? undefined,
    }));
    // The operator's own inbox (refunds sent back to them), for the header badge.
    if (can(access ?? null, 'support.read')) {
      void fetchInboxUnread().then((n) => setInboxUnread(n ?? undefined));
    }
  }, [access]);

  useEffect(() => {
    // An operator leaves this open all day; a queue that only updates on
    // reload is a queue they stop trusting. Only while the tab is in view (30 Nov).
    return pollWhileVisible(loadCounts, 60000);
  }, [loadCounts, pathname]);

  function signOut() {
    // Revokes a stored refresh token on the server before clearing (AUDIT 27.78).
    void signOutConsole().finally(() => router.replace('/ops/login'));
  }

  function toggleSidebar() {
    setCollapsed((c) => {
      writeSidebarCollapsed(!c, operator?.email ?? null);
      return !c;
    });
  }

  const groups = useMemo(() => visibleGroups(access ?? null, NAV_GROUPS), [access]);
  // The nav page that owns this path (longest href); a page with no nav entry is not judged here.
  const canOpenHere = useMemo(() => {
    if (!access || !pathname) return true;
    const owner = NAV_GROUPS.flatMap((g) => g.items)
      .filter((i) => pathname === i.href || pathname.startsWith(i.href + '/'))
      .sort((a, b) => b.href.length - a.href.length)[0];
    if (!owner?.need) return true;
    return canAny(access, typeof owner.need === 'string' ? [owner.need] : owner.need);
  }, [access, pathname]);

  // The LONGEST nav href that contains the path is the current one, so
  // /finance/payouts lights Payouts and not also Finance (its prefix).
  const isCurrent = useCallback((href: string) => {
    if (!pathname) return false;
    const contains = (h: string) => pathname === h || pathname.startsWith(h + '/');
    if (!contains(href)) return false;
    return !groups.some((g) => g.items.some((i) => i.href.length > href.length && contains(i.href)));
  }, [pathname, groups]);

  return (
    <div className="ops" data-theme={theme} data-collapsed={collapsed ? 'true' : undefined}>
      <a href="#ops-content" className="skip-link">Skip to content</a>
      <Sidebar
        groups={groups}
        counts={counts}
        collapsed={collapsed}
        onToggle={toggleSidebar}
        isCurrent={isCurrent}
        home={access ? landingFor(access) : homeFor(groups)}
      />

      <div className="ops__main">
        <TopBar
          access={access ?? null}
          operator={operator}
          sosOpen={counts.sos}
          inboxUnread={inboxUnread}
          theme={theme}
          onTheme={setTheme}
          onSignOut={signOut}
        />

        <SosBar access={access ?? null} />

        <main className="ops__content" id="ops-content" tabIndex={-1}>
          <div className="ops__page">
          {/* Console maintenance notices (module 15): a message from the platform's own admins.
              Plain text; it informs and never blocks the console. */}
          {(access?.notices ?? []).map((n) => (
            <div key={n.id} className="ops-banner ops-banner--notice" role="status" data-severity={n.severity}>
              <b>{n.severity === 'warning' ? 'Maintenance warning' : 'Notice'}</b>
              <span>{n.message}</span>
            </div>
          ))}

          {/* A recovery code was spent at sign-in and few are left. Said
              once, here, with the way to fix it. */}
          <RecoveryLowBanner />

          {/* 24 Nov (owner): anyone without two-step sign-in is told, with the way to fix it. */}
          {access?.two_step && !access.two_step.set_up ? (
            <div className="ops-banner ops-banner--notice ops-banner--twostep" role="status" data-severity="warning">
              <p className="ops-banner__line">
                <b>Two-step sign-in is not set up.</b>
                <span className="ops-banner__more"> In production you cannot sign in, approve anything or move money without it.</span>
              </p>
              <a className="sg-btn sg-btn--secondary sg-btn--sm" href="/ops/settings/security">Set up</a>
            </div>
          ) : null}

          {access === undefined ? (
            /* Nothing is rendered until we know what this operator holds.
               Rendering the page first meant it fired its own fetch during
               the gap, which for a locked-out account is a guaranteed 403
               and a console error on every load. */
            <div className="ops-loading" aria-busy="true" aria-live="polite">
              <span className="ops-skel ops-skel--text" style={{ width: '12rem' }} aria-hidden="true" />
              <span className="sr-only">Loading your console</span>
            </div>
          ) : !canOpenHere ? (
            /* 16 Nov sweep: a role on a page it has no link for saw that page's load error. */
            <div className="ops-empty" role="status" data-testid="no-access">
              <b>You don&apos;t have access to this page</b>
              <span>
                Your role does not include it. Ask a Super Admin to give you a role that does
                (Govern › Staff and roles), or go back to your start page.
              </span>
            </div>
          ) : isLockedOut(access) ? (
            /* Strict mode, no assignment. Without this the operator gets a
               blank nav and an empty table and has to guess why. */
            <div className="ops-empty" role="status">
              <b>Your account has no access yet</b>
              <span>
                Operator access is now granted per role and region, and
                nothing has been assigned to this account. Ask a Super Admin
                to assign you a role — until then there is nothing here to
                show you.
              </span>
            </div>
          ) : (
            <>
              {/* Owner 24 Nov: one place control on every page, at the top of the content. */}
              <PlaceBar access={access ?? null} />
              {children}
            </>
          )}
          </div>
          <ConsoleLegalLine access={access ?? null} />
        </main>
      </div>
    </div>
  );
}
