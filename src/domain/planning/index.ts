/**
 * Planning module (roadmap Stage 15) — long-term scenarios and the
 * deterministic projection engine. Pure TypeScript: no React, no database, no
 * floating point for money. Projections are assumptions, never ledger facts.
 */
export {
  InvalidScenarioError,
  SPENDING_BASES,
  EVENT_RECURRENCES,
  createPlanScenario,
  createPlanEvent,
  createPlanCategoryChange,
  createPlanCpf,
  DEFAULT_CPF_INTEREST_BP,
  adjustedSpending,
  defaultScenarioInput,
  type PlanScenario,
  type PlanEvent,
  type PlanCategoryChange,
  type PlanCpf,
  type CreatePlanCpfInput,
  type AdjustedSpending,
  type SpendingBasis,
  type EventRecurrence,
  type CreatePlanScenarioInput,
  type CreatePlanEventInput,
} from './scenario';
export {
  project,
  eventsInMonth,
  monthsBetween,
  type ProjectionStart,
  type ProjectionGoal,
  type ProjectionMonth,
  type ProjectionRun,
  type ProjectionResult,
  type ProjectionSnapshot,
  type Milestone,
  type MilestoneKind,
} from './projection';
