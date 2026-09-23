/**
 * Application navigation IA (ARCHITECTURE.md). Primary sections only —
 * every entry is a stable deep-linkable route. AI is deliberately NOT in the
 * primary nav; Settings is a quiet footer entry.
 */

import type { ComponentType } from 'react';
import { LayoutDashboard, ArrowLeftRight, Wallet, Target, PieChart, Settings, ChartColumn, Briefcase, MessageCircle } from 'lucide-react';

export interface NavSection {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly Icon: ComponentType<{ size?: number | string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  /** Reserved concepts render but are marked not-yet-built (still navigable to a placeholder). */
  readonly reserved?: boolean;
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
  // Roadmap Stage 18: the assistant is a secondary destination, never primary (AI stays optional).
  { id: 'assistant', label: 'Assistant', path: '/assistant', Icon: MessageCircle },
  { id: 'settings', label: 'Settings', path: '/settings', Icon: Settings },
];
