'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowRightLeft,
  BarChart2,
  ChartBar,
  ChevronDown,
  ClipboardCheck,
  CreditCard,
  FileDown,
  Home,
  Landmark,
  LogOut,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Settings,
  ShoppingBasket,
  Tag,
  Target,
  TrendingUp,
  User,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import QuickActionSheet from './QuickActionSheet';
import { motion, AnimatePresence } from 'framer-motion';
import { useAccounts, useCreditCards } from '../hooks/useLocalData';
import { useSubscriptionAlertCount } from '../hooks/useSubscriptions';
import SyncStatusIndicator from './ui/SyncStatus';
import { setCurrentUser } from '../lib/localdb-services';

export default function Navbar() {
  const pathname = usePathname() || '';
  const { user, logout } = useAuth();

  useEffect(() => {
    if (user) {
      setCurrentUser({
        id: user.id,
        name: user.name || 'User',
        color: 'blue',
      });
    }
  }, [user]);

  const [isQuickActionOpen, setIsQuickActionOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<'finance' | 'more' | null>(null);
  const [hoveredMenu, setHoveredMenu] = useState<'finance' | 'more' | null>(null);
  const financeMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const { accounts } = useAccounts();
  const { creditCards } = useCreditCards();
  const subAlertCount = useSubscriptionAlertCount();

  const isFinanceOpen = openMenu === 'finance' || hoveredMenu === 'finance';
  const isMoreOpen = openMenu === 'more' || hoveredMenu === 'more';

  const closeAllMenus = useCallback(() => {
    setOpenMenu(null);
    setHoveredMenu(null);
  }, []);

  const toggleMenu = useCallback((menu: 'finance' | 'more') => {
    setOpenMenu((prev) => {
      const next = prev === menu ? null : menu;
      if (next === null) setHoveredMenu(null);
      return next;
    });
  }, []);

  // Close open desktop/tablet dropdowns on navigation
  useEffect(() => {
    closeAllMenus();
  }, [pathname, closeAllMenus]);

  // Close open desktop/tablet dropdowns on outside tap/click or Escape
  useEffect(() => {
    if (!openMenu && !hoveredMenu) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        financeMenuRef.current?.contains(target) ||
        moreMenuRef.current?.contains(target)
      ) {
        return;
      }
      closeAllMenus();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAllMenus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu, hoveredMenu, closeAllMenus]);

  const allAccounts = useMemo(() => {
    const ccs = creditCards.map((c) => ({
      id: c.id,
      name: c.name || c.bankName || 'Credit Card',
      currency: 'INR',
      type: 'CREDIT_CARD',
    }));
    return [...accounts, ...ccs];
  }, [accounts, creditCards]);

  const handleOpenQuickAction = useCallback(() => setIsQuickActionOpen(true), []);
  const handleCloseQuickAction = useCallback(() => setIsQuickActionOpen(false), []);
  const handleOpenMobileMenu = useCallback(() => setIsMobileMenuOpen(true), []);
  const handleCloseMobileMenu = useCallback(() => setIsMobileMenuOpen(false), []);

  // Global Cmd/Ctrl+K shortcut to toggle Quick Command Sheet
  useEffect(() => {
    if (!user) return;
    const handleShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsQuickActionOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [user]);

  const isLoading = !user;

  // Active matchers aligned with user priorities
  const isDashboardActive = pathname === '/' || pathname === '/dashboard';
  const isFinanceActive = ['/finances', '/accounts', '/credit-cards'].some((p) =>
    pathname.startsWith(p)
  );
  const isDailyActive = pathname.startsWith('/daily');
  const isTransactionsActive = pathname.startsWith('/transactions');
  const isLoansActive = pathname.startsWith('/loans');
  const isMoreActive = [
    '/analytics',
    '/portfolio',
    '/reports',
    '/budgets',
    '/pantry',
    '/recurring',
    '/settings',
    '/profile',
  ].some((p) => pathname.startsWith(p));

  // Primary Mobile Dock: all 5 priority modules + More drawer trigger
  const mobileDockItems = [
    { href: '/dashboard', label: 'Home', icon: Home, active: isDashboardActive },
    { href: '/finances', label: 'Finance', icon: Wallet, active: isFinanceActive },
    { href: '/daily', label: 'Tally', icon: ClipboardCheck, active: isDailyActive },
    { href: '/transactions', label: 'Txns', icon: ArrowRightLeft, active: isTransactionsActive },
    { href: '/loans', label: 'Loans', icon: Landmark, active: isLoansActive },
  ];

  // Desktop "More" dropdown groups (secondary / lower-priority modules)
  const secondaryInsights = [
    {
      href: '/analytics',
      label: 'Analytics',
      desc: 'Charts & spending insights',
      icon: BarChart2,
      iconBg: 'bg-purple-500/15 text-purple-400',
    },
    {
      href: '/portfolio',
      label: 'Portfolio',
      desc: 'Stocks & P&L tracking',
      icon: TrendingUp,
      iconBg: 'bg-blue-500/15 text-blue-400',
    },
    {
      href: '/reports',
      label: 'Reports',
      desc: 'Export PDF & Excel',
      icon: FileDown,
      iconBg: 'bg-cyan-500/15 text-cyan-400',
    },
  ];

  const secondaryPlanning = [
    {
      href: '/budgets',
      label: 'Budgets',
      desc: 'Limits & envelopes',
      icon: Target,
      iconBg: 'bg-amber-500/15 text-amber-400',
    },
    {
      href: '/pantry',
      label: 'Virtual Pantry',
      desc: 'Smart grocery inventory',
      icon: ShoppingBasket,
      iconBg: 'bg-teal-500/15 text-teal-400',
    },
    {
      href: '/recurring',
      label: 'Subscriptions & Bills',
      desc: 'Renewals, alerts & projections',
      icon: RefreshCw,
      iconBg: 'bg-emerald-500/15 text-emerald-400',
      badge: subAlertCount,
    },
    {
      href: '/settings/categories',
      label: 'Categories',
      desc: 'Manage custom categories',
      icon: Tag,
      iconBg: 'bg-rose-500/15 text-rose-400',
    },
  ];

  const desktopNavLinkClass = (active: boolean) =>
    `px-2 lg:px-3 py-1.5 rounded-xl text-[13px] lg:text-sm font-medium transition-all flex items-center gap-1 whitespace-nowrap shrink-0 ${
      active
        ? 'text-white bg-white/10 shadow-sm'
        : 'text-gray-400 hover:text-white hover:bg-white/5'
    }`;

  return (
    <>
      {/* ── DESKTOP NAVIGATION ───────────────────────────────────────────── */}
      <nav className="hidden md:block bg-black/80 backdrop-blur-xl border-b border-white/5 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-3 lg:px-6">
          <div className="flex items-center justify-between h-16 gap-3">
            <div className="flex items-center gap-3 lg:gap-5 shrink-0">
              {/* Brand Logo */}
              <Link href="/dashboard" className="flex items-center gap-2 shrink-0">
                <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-purple-600 rounded-lg flex items-center justify-center text-white font-bold text-lg shadow-lg shadow-purple-900/20">
                  P
                </div>
                <span className="hidden lg:inline text-lg xl:text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-purple-500 whitespace-nowrap">
                  PocketTogether
                </span>
              </Link>

              {/* Priority Links: Dashboard · My Finance · Daily Tally · Transactions · Loans · More */}
              {!isLoading && (
                <div className="flex items-center gap-0.5 lg:gap-1 shrink-0">
                  <Link href="/dashboard" className={desktopNavLinkClass(isDashboardActive)}>
                    Dashboard
                  </Link>

                  {/* My Finance with sub-links dropdown */}
                  <div
                    ref={financeMenuRef}
                    className="relative shrink-0"
                    onPointerEnter={(e) => {
                      if (e.pointerType === 'mouse') {
                        setHoveredMenu('finance');
                        setOpenMenu((prev) => (prev && prev !== 'finance' ? null : prev));
                      }
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType === 'mouse') setHoveredMenu(null);
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleMenu('finance')}
                      aria-expanded={isFinanceOpen}
                      aria-haspopup="menu"
                      className={desktopNavLinkClass(isFinanceActive || isFinanceOpen)}
                    >
                      My Finance
                      <ChevronDown
                        className={`h-3.5 w-3.5 opacity-70 transition-transform duration-150 ${
                          isFinanceOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    <div
                      className={`absolute top-full left-0 pt-2 w-52 z-50 transition-all duration-150 ${
                        isFinanceOpen
                          ? 'opacity-100 visible pointer-events-auto'
                          : 'opacity-0 invisible pointer-events-none'
                      }`}
                    >
                      <div
                        role="menu"
                        className="bg-[#1c1c1e]/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl p-1.5 space-y-0.5 max-h-[calc(100vh-5rem)] overflow-y-auto"
                      >
                        <Link
                          role="menuitem"
                          href="/finances"
                          onClick={closeAllMenus}
                          className={`flex items-center gap-2.5 px-3 py-2 text-sm rounded-xl transition-colors ${
                            pathname === '/finances'
                              ? 'bg-white/10 text-white font-semibold'
                              : 'text-gray-300 hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <ChartBar className="h-4 w-4 text-blue-400" /> Overview
                        </Link>
                        <Link
                          role="menuitem"
                          href="/accounts"
                          onClick={closeAllMenus}
                          className={`flex items-center gap-2.5 px-3 py-2 text-sm rounded-xl transition-colors ${
                            pathname.startsWith('/accounts')
                              ? 'bg-white/10 text-white font-semibold'
                              : 'text-gray-300 hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <Wallet className="h-4 w-4 text-emerald-400" /> Accounts
                        </Link>
                        <Link
                          role="menuitem"
                          href="/credit-cards"
                          onClick={closeAllMenus}
                          className={`flex items-center gap-2.5 px-3 py-2 text-sm rounded-xl transition-colors ${
                            pathname.startsWith('/credit-cards')
                              ? 'bg-white/10 text-white font-semibold'
                              : 'text-gray-300 hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <CreditCard className="h-4 w-4 text-amber-400" /> Credit Cards
                        </Link>
                      </div>
                    </div>
                  </div>

                  <Link href="/daily" className={desktopNavLinkClass(isDailyActive)}>
                    Daily Tally
                  </Link>

                  <Link
                    href="/transactions"
                    className={desktopNavLinkClass(isTransactionsActive)}
                  >
                    Transactions
                  </Link>

                  <Link href="/loans" className={desktopNavLinkClass(isLoansActive)}>
                    Loans
                  </Link>

                  {/* Divider before secondary modules */}
                  <div className="hidden lg:block h-5 w-px bg-white/10 mx-1" />

                  {/* Secondary Modules Dropdown ("More") */}
                  <div
                    ref={moreMenuRef}
                    className="relative shrink-0"
                    onPointerEnter={(e) => {
                      if (e.pointerType === 'mouse') {
                        setHoveredMenu('more');
                        setOpenMenu((prev) => (prev && prev !== 'more' ? null : prev));
                      }
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType === 'mouse') setHoveredMenu(null);
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleMenu('more')}
                      aria-expanded={isMoreOpen}
                      aria-haspopup="menu"
                      className={desktopNavLinkClass(isMoreActive || isMoreOpen)}
                    >
                      More
                      {subAlertCount > 0 && (
                        <span className="ml-0.5 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-black text-[10px] font-bold leading-none">
                          {subAlertCount}
                        </span>
                      )}
                      <ChevronDown
                        className={`h-3.5 w-3.5 opacity-70 transition-transform duration-150 ${
                          isMoreOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    <div
                      className={`absolute top-full right-0 lg:left-0 lg:right-auto pt-2 w-64 max-w-[calc(100vw-1.5rem)] z-50 transition-all duration-150 ${
                        isMoreOpen
                          ? 'opacity-100 visible pointer-events-auto'
                          : 'opacity-0 invisible pointer-events-none'
                      }`}
                    >
                      <div
                        role="menu"
                        className="bg-[#1c1c1e]/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl p-2 space-y-2 max-h-[calc(100vh-5rem)] overflow-y-auto"
                      >
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 px-2.5 py-1">
                            Insights & Wealth
                          </p>
                          <div className="space-y-0.5">
                            {secondaryInsights.map((item) => {
                              const Icon = item.icon;
                              const active = pathname.startsWith(item.href);
                              return (
                                <Link
                                  key={item.href}
                                  role="menuitem"
                                  href={item.href}
                                  onClick={closeAllMenus}
                                  className={`flex items-center gap-3 px-2.5 py-2 rounded-xl transition-colors ${
                                    active
                                      ? 'bg-white/10 text-white'
                                      : 'text-gray-300 hover:text-white hover:bg-white/5'
                                  }`}
                                >
                                  <span
                                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${item.iconBg}`}
                                  >
                                    <Icon className="w-4 h-4" />
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center justify-between gap-2 text-sm font-medium leading-tight">
                                      <span className="truncate">{item.label}</span>
                                      {typeof (item as { badge?: number }).badge === 'number' &&
                                        (item as { badge?: number }).badge! > 0 && (
                                          <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                                            {(item as { badge?: number }).badge}
                                          </span>
                                        )}
                                    </span>
                                    <span className="block text-[11px] text-gray-500 leading-tight mt-0.5">
                                      {item.desc}
                                    </span>
                                  </span>
                                </Link>
                              );
                            })}
                          </div>
                        </div>

                        <div className="h-px bg-white/5 mx-2" />

                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 px-2.5 py-1">
                            Planning & Setup
                          </p>
                          <div className="space-y-0.5">
                            {secondaryPlanning.map((item) => {
                              const Icon = item.icon;
                              const active = pathname.startsWith(item.href);
                              return (
                                <Link
                                  key={item.href}
                                  role="menuitem"
                                  href={item.href}
                                  onClick={closeAllMenus}
                                  className={`flex items-center gap-3 px-2.5 py-2 rounded-xl transition-colors ${
                                    active
                                      ? 'bg-white/10 text-white'
                                      : 'text-gray-300 hover:text-white hover:bg-white/5'
                                  }`}
                                >
                                  <span
                                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${item.iconBg}`}
                                  >
                                    <Icon className="w-4 h-4" />
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center justify-between gap-2 text-sm font-medium leading-tight">
                                      <span className="truncate">{item.label}</span>
                                      {typeof (item as { badge?: number }).badge === 'number' &&
                                        (item as { badge?: number }).badge! > 0 && (
                                          <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                                            {(item as { badge?: number }).badge}
                                          </span>
                                        )}
                                    </span>
                                    <span className="block text-[11px] text-gray-500 leading-tight mt-0.5">
                                      {item.desc}
                                    </span>
                                  </span>
                                </Link>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right Actions */}
            <div className="flex items-center gap-1.5 lg:gap-2.5 shrink-0">
              {!isLoading ? (
                <>
                  <SyncStatusIndicator />

                  <button
                    onClick={handleOpenQuickAction}
                    className="bg-gradient-to-r from-blue-500 to-purple-600 hover:opacity-95 text-white px-2.5 lg:px-3.5 py-2 rounded-xl text-sm font-bold flex items-center gap-1.5 transition-all shadow-lg shadow-purple-900/30 active:scale-95 whitespace-nowrap shrink-0"
                    title="Quick Add (Ctrl/Cmd + K)"
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    <span className="hidden xl:inline">Add New</span>
                    <span className="hidden lg:inline xl:hidden">Add</span>
                    <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 rounded-md bg-white/15 text-[10px] font-mono font-semibold text-white/90">
                      ⌘K
                    </kbd>
                  </button>

                  <div className="hidden lg:block h-6 w-px bg-white/10" />

                  <div className="flex items-center gap-0.5 lg:gap-1.5">
                    <Link
                      href="/settings"
                      className={`p-2 rounded-xl transition-colors shrink-0 ${
                        pathname === '/settings'
                          ? 'text-white bg-white/10'
                          : 'text-gray-400 hover:text-white hover:bg-white/5'
                      }`}
                      title="Settings"
                    >
                      <Settings className="h-5 w-5" />
                    </Link>
                    <Link
                      href="/profile"
                      className="flex items-center gap-2 text-sm font-medium text-gray-300 hover:text-white p-1.5 lg:p-2 rounded-xl hover:bg-white/5 transition-colors shrink-0"
                      title="Profile"
                    >
                      <User className="h-5 w-5" />
                      <span className="hidden 2xl:inline max-w-[110px] truncate">
                        {user?.name}
                      </span>
                    </Link>
                    <button
                      onClick={logout}
                      className="p-2 rounded-xl text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0"
                      title="Log Out"
                    >
                      <LogOut className="h-4.5 w-4.5" />
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-4 animate-pulse">
                  <div className="w-20 h-8 bg-white/10 rounded-lg" />
                  <div className="w-8 h-8 bg-white/10 rounded-full" />
                </div>
              )}
            </div>
          </div>
        </div>
      </nav>

      {/* ── MOBILE FLOATING QUICK-ADD FAB ────────────────────────────────── */}
      <motion.button
        type="button"
        onClick={() => {
          if (isLoading) return;
          if (navigator.vibrate) navigator.vibrate(15);
          handleOpenQuickAction();
        }}
        aria-label="Add transaction"
        className={`md:hidden fixed right-4 bottom-24 mb-safe z-40 w-13 h-13 rounded-2xl flex items-center justify-center text-white shadow-2xl shadow-purple-900/40 border border-white/15 ${
          isLoading
            ? 'bg-gray-700 cursor-not-allowed opacity-50'
            : 'bg-gradient-to-tr from-blue-500 to-purple-600'
        }`}
        whileTap={!isLoading ? { scale: 0.9 } : undefined}
        transition={{ type: 'spring', stiffness: 400, damping: 20 }}
      >
        <Plus className="h-6 w-6 stroke-[2.75]" />
      </motion.button>

      {/* ── MOBILE PRIORITY DOCK (Home · Finance · Tally · Txns · Loans · More) ─ */}
      <nav className="md:hidden fixed bottom-4 left-3 right-3 bg-[#1c1c1e]/90 backdrop-blur-2xl border border-white/10 z-50 rounded-[1.75rem] shadow-2xl shadow-black/80 px-1.5 py-1.5 mb-safe">
        <div className="grid grid-cols-6 items-center gap-0.5">
          {mobileDockItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={isLoading ? '#' : item.href}
                onClick={(e) => {
                  if (isLoading) e.preventDefault();
                  else if (navigator.vibrate) navigator.vibrate(8);
                }}
                className={`relative flex flex-col items-center justify-center py-2 px-1 rounded-2xl transition-all duration-200 ${
                  isLoading
                    ? 'opacity-50'
                    : item.active
                    ? 'text-blue-400 bg-blue-500/15'
                    : 'text-gray-400 hover:text-gray-200 active:scale-95'
                }`}
              >
                <Icon
                  className={`h-5 w-5 transition-all ${
                    item.active ? 'stroke-[2.4]' : 'stroke-[1.9]'
                  }`}
                />
                <span
                  className={`text-[10px] leading-none mt-1 font-semibold truncate max-w-full ${
                    item.active ? 'text-blue-300' : 'text-gray-500'
                  }`}
                >
                  {item.label}
                </span>
              </Link>
            );
          })}

          {/* More Trigger */}
          <button
            type="button"
            onClick={() => {
              if (isLoading) return;
              if (navigator.vibrate) navigator.vibrate(8);
              handleOpenMobileMenu();
            }}
            className={`relative flex flex-col items-center justify-center py-2 px-1 rounded-2xl transition-all duration-200 ${
              isLoading
                ? 'opacity-50'
                : isMobileMenuOpen || isMoreActive
                ? 'text-purple-400 bg-purple-500/15'
                : 'text-gray-400 hover:text-gray-200 active:scale-95'
            }`}
          >
            <div className="relative">
              <MoreHorizontal className="h-5 w-5 stroke-[2.2]" />
              {subAlertCount > 0 && (
                <span className="absolute -top-1 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-amber-500 text-black text-[9px] font-bold flex items-center justify-center leading-none">
                  {subAlertCount}
                </span>
              )}
            </div>
            <span
              className={`text-[10px] leading-none mt-1 font-semibold ${
                isMobileMenuOpen || isMoreActive ? 'text-purple-300' : 'text-gray-500'
              }`}
            >
              More
            </span>
          </button>
        </div>
      </nav>

      {/* ── MOBILE "MORE" DRAWER (Secondary Modules & Account) ───────────── */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex flex-col">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={handleCloseMobileMenu}
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 260 }}
              className="absolute bottom-0 left-0 right-0 bg-[#141416] rounded-t-[2rem] border-t border-white/10 flex flex-col max-h-[88vh]"
            >
              {/* Handle */}
              <div className="w-full flex justify-center pt-3 pb-1">
                <div className="w-12 h-1.5 bg-white/15 rounded-full" />
              </div>

              <div className="p-4 pt-2 overflow-y-auto pb-safe space-y-4">
                <div className="flex items-center justify-between px-1">
                  <div>
                    <h3 className="text-xl font-bold text-white">More Modules</h3>
                    <p className="text-xs text-gray-500">
                      Secondary tools, insights & account settings
                    </p>
                  </div>
                  <button
                    onClick={handleCloseMobileMenu}
                    className="w-8 h-8 flex items-center justify-center bg-white/10 rounded-full text-gray-300"
                    aria-label="Close menu"
                  >
                    <ChevronDown className="h-5 w-5" />
                  </button>
                </div>

                {/* Quick Wallet Shortcuts */}
                <div className="grid grid-cols-2 gap-2.5">
                  <Link
                    href="/accounts"
                    onClick={handleCloseMobileMenu}
                    className="flex items-center gap-3 p-3.5 rounded-2xl bg-[#1c1c1e] border border-white/5 active:scale-[0.98] transition-all"
                  >
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/15 flex items-center justify-center text-emerald-400 shrink-0">
                      <Wallet className="h-5 w-5" />
                    </div>
                    <span className="text-sm font-semibold text-white">Accounts</span>
                  </Link>
                  <Link
                    href="/credit-cards"
                    onClick={handleCloseMobileMenu}
                    className="flex items-center gap-3 p-3.5 rounded-2xl bg-[#1c1c1e] border border-white/5 active:scale-[0.98] transition-all"
                  >
                    <div className="w-9 h-9 rounded-xl bg-amber-500/15 flex items-center justify-center text-amber-400 shrink-0">
                      <CreditCard className="h-5 w-5" />
                    </div>
                    <span className="text-sm font-semibold text-white">Cards</span>
                  </Link>
                </div>

                {/* Group 1: Insights & Wealth */}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 px-2 mb-1.5">
                    Insights & Wealth
                  </p>
                  <div className="bg-[#1c1c1e] rounded-3xl overflow-hidden border border-white/5 divide-y divide-white/5">
                    {secondaryInsights.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={handleCloseMobileMenu}
                          className="flex items-center gap-3.5 px-4 py-3.5 active:bg-white/5 transition-colors"
                        >
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${item.iconBg}`}
                          >
                            <Icon className="h-5 w-5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <span className="flex items-center gap-2 text-sm font-semibold text-white">
                              <span>{item.label}</span>
                              {typeof (item as { badge?: number }).badge === 'number' &&
                                (item as { badge?: number }).badge! > 0 && (
                                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                                    {(item as { badge?: number }).badge}
                                  </span>
                                )}
                            </span>
                            <span className="block text-xs text-gray-500">{item.desc}</span>
                          </div>
                          <ChevronDown className="h-4 w-4 -rotate-90 text-gray-600 shrink-0" />
                        </Link>
                      );
                    })}
                  </div>
                </div>

                {/* Group 2: Planning & Setup */}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 px-2 mb-1.5">
                    Planning & Setup
                  </p>
                  <div className="bg-[#1c1c1e] rounded-3xl overflow-hidden border border-white/5 divide-y divide-white/5">
                    {secondaryPlanning.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={handleCloseMobileMenu}
                          className="flex items-center gap-3.5 px-4 py-3.5 active:bg-white/5 transition-colors"
                        >
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${item.iconBg}`}
                          >
                            <Icon className="h-5 w-5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <span className="flex items-center gap-2 text-sm font-semibold text-white">
                              <span>{item.label}</span>
                              {typeof (item as { badge?: number }).badge === 'number' &&
                                (item as { badge?: number }).badge! > 0 && (
                                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                                    {(item as { badge?: number }).badge}
                                  </span>
                                )}
                            </span>
                            <span className="block text-xs text-gray-500">{item.desc}</span>
                          </div>
                          <ChevronDown className="h-4 w-4 -rotate-90 text-gray-600 shrink-0" />
                        </Link>
                      );
                    })}
                  </div>
                </div>

                {/* Group 3: Account */}
                <div className="bg-[#1c1c1e] rounded-3xl overflow-hidden border border-white/5 divide-y divide-white/5">
                  <Link
                    href="/profile"
                    onClick={handleCloseMobileMenu}
                    className="flex items-center gap-3.5 px-4 py-3.5 active:bg-white/5 transition-colors"
                  >
                    <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-gray-300 shrink-0">
                      <User className="h-5 w-5" />
                    </div>
                    <span className="text-sm font-semibold text-white flex-1">
                      My Profile
                    </span>
                    <ChevronDown className="h-4 w-4 -rotate-90 text-gray-600 shrink-0" />
                  </Link>
                  <Link
                    href="/settings"
                    onClick={handleCloseMobileMenu}
                    className="flex items-center gap-3.5 px-4 py-3.5 active:bg-white/5 transition-colors"
                  >
                    <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-gray-300 shrink-0">
                      <Settings className="h-5 w-5" />
                    </div>
                    <span className="text-sm font-semibold text-white flex-1">
                      App Settings
                    </span>
                    <ChevronDown className="h-4 w-4 -rotate-90 text-gray-600 shrink-0" />
                  </Link>
                </div>

                <button
                  onClick={logout}
                  className="w-full flex items-center justify-center gap-2 p-3.5 bg-red-500/15 border border-red-500/20 text-red-400 rounded-2xl text-sm font-bold hover:bg-red-500/20 transition-colors"
                >
                  <LogOut className="h-4 w-4" /> Log Out
                </button>

                <div className="h-4" />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Global Quick Action Sheet */}
      <QuickActionSheet
        isOpen={isQuickActionOpen}
        onClose={handleCloseQuickAction}
        accounts={allAccounts}
      />
    </>
  );
}
