/**
 * Application navigation IA (ARCHITECTURE.md). Every entry is a stable
 * deep-linkable route. On the web the assistant is NOT in the sidebar: it is
 * the round floating button at the bottom right of every page except
 * `/assistant` itself (design round 4, `ASSISTANT_NAV`), and Settings is a
 * quiet footer entry. Under 768px the bottom bar is `MOBILE_NAV` instead, where
 * Ask (the assistant) is primary (owner decision, 2026-10-18) and there is no
 * floating button; AI stays optional there, see AssistantRoute.
 */

import type { ComponentType } from 'react';
import { LayoutDashboard, ArrowLeftRight, Wallet, Target, PieChart, Settings, ChartColumn, Briefcase, MessageCircle, House, Plus, Menu, HandCoins } from 'lucide-react';

export interface NavSection {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly Icon: ComponentType<{ size?: number | string; strokeWidth?: number | string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  /** Reserved concepts render but are marked not-yet-built (still navigable to a placeholder). */
  readonly reserved?: boolean;
  /** Mobile bar only: the Add button instead of a plain link. */
  readonly action?: 'add';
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
 * Investments (Stage 15) and Money owed are non-primary destinations (like `/net-worth`): the
 * primary bar stays at five items. Reports is also reachable from the Overview
 * month-flow section and Investments from the Overview account balances.
 */
export const SECONDARY_NAV: readonly NavSection[] = [
  { id: 'reports', label: 'Reports', path: '/reports', Icon: ChartColumn },
  { id: 'investments', label: 'Investments', path: '/investments', Icon: Briefcase },
  { id: 'owed', label: 'Money owed', path: '/owed', Icon: HandCoins },
  { id: 'settings', label: 'Settings', path: '/settings', Icon: Settings },
];

/** The assistant on the web: the floating button (roadmap Stage 18; design round 4). */
export const ASSISTANT_NAV: NavSection = { id: 'assistant', label: 'Assistant', path: '/assistant', Icon: MessageCircle };

/**
 * The phone bottom bar (under 768px): Home, Activity, Add (a flat accent pill
 * in line with the others), Ask and More. Add opens the Add screen (`/add`);
 * More opens the More page (`/more`, approved board: More.dc.html), which lists
 * `MOBILE_MORE_NAV` in groups. The routes are the same as on the web, so every
 * deep link still works.
 */
export const MOBILE_NAV: readonly NavSection[] = [
  { id: 'overview', label: 'Home', path: '/', Icon: House },
  { id: 'transactions', label: 'Activity', path: '/transactions', Icon: ArrowLeftRight },
  { id: 'add', label: 'Add', path: '/add', Icon: Plus, action: 'add' },
  { id: 'assistant', label: 'Ask', path: ASSISTANT_NAV.path, Icon: MessageCircle },
  { id: 'more', label: 'More', path: '/more', Icon: Menu },
];

/**
 * The phone More page, in the redesign's order (Meridian phone redesign, More screen): Portfolio
 * first, then Budget, Goals, Plan, Reports, Money owed and Settings (More groups Money owed under Planning). Portfolio is the phone's name for the
 * Investments page; the route stays `/investments`.
 */
export const MOBILE_MORE_NAV: readonly NavSection[] = [
  { id: 'investments', label: 'Portfolio', path: '/investments', Icon: Briefcase },
  ...PRIMARY_NAV.filter((item) => ['budget', 'goals', 'plan'].includes(item.id)),
  ...SECONDARY_NAV.filter((item) => item.id !== 'investments'),
];

/** The More page's groups (approved board: More.dc.html), by `MOBILE_MORE_NAV` id. */
export const MORE_GROUPS: readonly { readonly id: string; readonly title: string; readonly items: readonly string[] }[] = [
  { id: 'investing', title: 'Investing', items: ['investments'] },
  { id: 'planning', title: 'Planning', items: ['budget', 'goals', 'plan', 'owed'] },
  { id: 'app', title: 'App', items: ['reports', 'settings'] },
];
