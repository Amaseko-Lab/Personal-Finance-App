/**
 * Application navigation IA (ARCHITECTURE.md). Every entry is a stable
 * deep-linkable route. On the web AI is deliberately NOT in the primary nav
 * and Settings is a quiet footer entry. Under 768px the bottom bar is
 * `MOBILE_NAV` instead, where Ask (the assistant) is primary (owner decision,
 * 2026-10-18); AI stays optional there, see AssistantRoute.
 */

import type { ComponentType } from 'react';
import { LayoutDashboard, ArrowLeftRight, Wallet, Target, PieChart, Settings, ChartColumn, Briefcase, MessageCircle, House, Plus, Menu } from 'lucide-react';

export interface NavSection {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly Icon: ComponentType<{ size?: number | string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  /** Reserved concepts render but are marked not-yet-built (still navigable to a placeholder). */
  readonly reserved?: boolean;
  /** Mobile bar only: a button that opens add-by-typing or the More sheet instead of a plain link. */
  readonly action?: 'add' | 'more';
}

/** The ≤5 primary items (UX_RULES §3: mobile bottom bar max 5, icon + label). */
export const PRIMARY_NAV: readonly NavSection[] = [
  { id: 'overview', label: 'Overview', path: '/', Icon: LayoutDashboard },
  { id: 'transactions', label: 'Transactions', path: '/transactions', Icon: ArrowLeftRight },
  { id: 'budget', label: 'Budget', path: '/budget', Icon: Wallet },
  { id: 'goals', label: 'Goals', path: '/goals', Icon: Target },
  { id: 'plan', label: 'Plan', path: '/plan', Icon: PieChart },
];

/**
 * The quiet secondary list in the desktop sidebar footer. Reports (Stage 14) and
 * Investments (Stage 15) are non-primary destinations (like `/net-worth`): the
 * primary bar stays at five items. Reports is also reachable from the Overview
 * month-flow section and Investments from the Overview account balances.
 */
export const SECONDARY_NAV: readonly NavSection[] = [
  { id: 'reports', label: 'Reports', path: '/reports', Icon: ChartColumn },
  { id: 'investments', label: 'Investments', path: '/investments', Icon: Briefcase },
  // Roadmap Stage 18: on the web the assistant is a secondary destination (AI stays optional); MOBILE_NAV overrides this.
  { id: 'assistant', label: 'Assistant', path: '/assistant', Icon: MessageCircle },
  { id: 'settings', label: 'Settings', path: '/settings', Icon: Settings },
];

/**
 * The phone bottom bar (design round 3, under 768px): Home, Activity, Add as
 * a raised centre button, Ask and More. Add opens add-by-typing on
 * Transactions; More opens a sheet with `MOBILE_MORE_NAV`. The routes are the
 * same as on the web, so every deep link still works.
 */
export const MOBILE_NAV: readonly NavSection[] = [
  { id: 'overview', label: 'Home', path: '/', Icon: House },
  { id: 'transactions', label: 'Activity', path: '/transactions', Icon: ArrowLeftRight },
  { id: 'add', label: 'Add', path: '/transactions', Icon: Plus, action: 'add' },
  { id: 'assistant', label: 'Ask', path: '/assistant', Icon: MessageCircle },
  { id: 'more', label: 'More', path: '', Icon: Menu, action: 'more' },
];

/** The phone More sheet. */
export const MOBILE_MORE_NAV: readonly NavSection[] = [
  ...PRIMARY_NAV.filter((item) => ['budget', 'goals', 'plan'].includes(item.id)),
  ...SECONDARY_NAV.filter((item) => item.id !== 'assistant'),
];
