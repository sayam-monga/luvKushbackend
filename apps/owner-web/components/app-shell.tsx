'use client';

import type { Permission } from '@wholesaleos/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  Banknote, BarChart3, Bell, BellOff, ClipboardList, Ruler, UserCog, ChevronsUpDown, Settings, FileText, LayoutGrid, LogOut, Menu, Package, QrCode,
  ScrollText, Users, Warehouse, type LucideIcon, Grid3x3, Tags, PackagePlus } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useRealtime } from '@/lib/realtime';
import { NotificationBell } from './notification-bell';
import { cn, Loading } from './ui';

interface NavItem { href: string; label: string; icon: LucideIcon; perm?: Permission }
const NAV: { section?: string; items: NavItem[] }[] = [
  { items: [{ href: '/dashboard', label: 'Dashboard', icon: LayoutGrid }] },
  {
    section: 'Sales',
    items: [
      { href: '/orders', label: 'Orders', icon: ClipboardList, perm: 'order.read' },
      { href: '/invoices', label: 'Bills', icon: FileText, perm: 'invoice.read' },
      { href: '/payments', label: 'Payments', icon: Banknote, perm: 'payment.read' },
      { href: '/payments/cheques', label: 'Cheques in hand', icon: ScrollText, perm: 'payment.read' },
      { href: '/customers', label: 'Customers', icon: Users, perm: 'customer.read' },
      { href: '/reports/outstanding', label: 'Outstanding', icon: BarChart3, perm: 'report.read' },
    ],
  },
  {
    section: 'Inventory',
    items: [
      { href: '/products', label: 'Products', icon: Package, perm: 'product.read' },
      { href: '/products/labels', label: 'Product labels', icon: QrCode, perm: 'product.read' },
      { href: '/products/qr-sheets', label: 'Sticker sheets', icon: Grid3x3, perm: 'product.read' },
      { href: '/stock/stickers', label: 'Box stickers', icon: Tags, perm: 'inventory.read' },
      { href: '/stock/receive', label: 'Receive or label', icon: PackagePlus, perm: 'inventory.add' },
      { href: '/stock', label: 'Stock', icon: Warehouse, perm: 'inventory.read' },
      { href: '/units', label: 'Units', icon: Ruler, perm: 'product.read' },
    ],
  },
  {
    section: 'Business',
    items: [
      { href: '/users', label: 'Users', icon: UserCog, perm: 'user.manage' },
      { href: '/settings', label: 'Settings', icon: Settings, perm: 'settings.manage' },
    ],
  },
];

const ALL_HREFS = NAV.flatMap((g) => g.items.map((i) => i.href));
const matches = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** The most specific item wins: /payments/cheques lights "Cheques in hand", /payments/new lights "Payments". */
function isActive(pathname: string, item: NavItem) {
  if (!matches(pathname, item.href)) return false;
  return !ALL_HREFS.some((h) => h.length > item.href.length && matches(pathname, h));
}

function UserMenu() {
  const { session, signOut, can } = useAuth();
  const { soundOn, setSoundOn } = useRealtime();
  const qc = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  if (!session) return null;
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-zinc-100"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-zinc-900">{session.user.name}</span>
          <span className="block truncate text-[12px] text-zinc-500">{session.user.email}</span>
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-zinc-400" strokeWidth={1.75} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute bottom-full left-0 right-0 mb-1 rounded-md border border-zinc-200 bg-white py-1 shadow-pop">
          <div className="px-3 py-1.5 text-[12px] text-zinc-500">{session.role.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())}</div>
          {can('order.read') && (
            <button
              role="menuitemcheckbox"
              aria-checked={soundOn}
              type="button"
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-zinc-800 hover:bg-zinc-100"
              onClick={() => setSoundOn(!soundOn)}
            >
              {soundOn ? <Bell className="h-4 w-4 text-zinc-500" strokeWidth={1.75} aria-hidden /> : <BellOff className="h-4 w-4 text-zinc-500" strokeWidth={1.75} aria-hidden />}
              <span className="flex-1">Alert sound</span>
              <span className="text-[12px] text-zinc-500">{soundOn ? 'On' : 'Off'}</span>
            </button>
          )}
          <button
            role="menuitem"
            type="button"
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-zinc-800 hover:bg-zinc-100"
            onClick={async () => {
              await signOut();
              qc.clear();
              router.replace('/login');
            }}
          >
            <LogOut className="h-4 w-4 text-zinc-500" strokeWidth={1.75} aria-hidden />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { can, session } = useAuth();
  return (
    <div className="flex h-full flex-col border-r border-zinc-200 bg-white">
      <div className="flex h-14 items-center justify-between gap-2 border-b border-zinc-200 pl-4 pr-2">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold tracking-[-0.01em] text-zinc-900">WholesaleOS</div>
          <div className="truncate text-[12px] text-zinc-500">{session?.tenant.name}</div>
        </div>
        {can('order.read') && <NotificationBell />}
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Main">
        {NAV.map((group, gi) => {
          const items = group.items.filter((i) => !i.perm || can(i.perm));
          if (!items.length) return null;
          return (
            <div key={gi}>
              {group.section && <div className="px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wide text-zinc-400">{group.section}</div>}
              <ul className="space-y-px">
                {items.map((item) => {
                  const active = isActive(pathname, item);
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium transition-colors',
                          active ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900',
                        )}
                      >
                        <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-zinc-900' : 'text-zinc-500')} strokeWidth={1.75} aria-hidden />
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="border-t border-zinc-200 p-2">
        <UserMenu />
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { ready, isAuthenticated, refreshMe, can } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    if (ready && !isAuthenticated) {
      router.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    }
  }, [ready, isAuthenticated, router]);

  // Pick up permission/role changes made by an admin since the last login
  useEffect(() => {
    if (ready && isAuthenticated) refreshMe().catch(() => undefined);
  }, [ready, isAuthenticated, refreshMe]);

  useEffect(() => setDrawer(false), [pathname]);

  if (!ready || !isAuthenticated) return <Loading label="Loading" className="min-h-screen" />;

  return (
    <div className="app-content min-h-screen lg:pl-[232px]">
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-[232px] lg:block">
        <Sidebar />
      </aside>
      {drawer && (
        <div className="no-print fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-zinc-900/30" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 w-[232px]">
            <Sidebar onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}
      <header className="no-print sticky top-0 z-20 flex h-12 items-center gap-2 border-b border-zinc-200 bg-white px-3 lg:hidden">
        <button type="button" onClick={() => setDrawer(true)} className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100" aria-label="Open menu">
          <Menu className="h-5 w-5" strokeWidth={1.75} />
        </button>
        <span className="flex-1 text-[14px] font-semibold">WholesaleOS</span>
        {can('order.read') && <NotificationBell align="right" />}
      </header>
      <main className="px-4 py-6 lg:px-8">{children}</main>
    </div>
  );
}
