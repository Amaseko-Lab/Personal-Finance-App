/**
 * A reserved section placeholder — clearly labeled, not a fake screen.
 * Real financial screens arrive in later stages.
 */

import type { ReactElement } from 'react';
import { PageHeader } from '../shell/AppShell';
import { EmptyState } from '../../components/ui/States';

export interface SectionPlaceholderProps {
  readonly title: string;
  readonly section: string;
  readonly planned: string;
}

export function SectionPlaceholder({ title, section, planned }: SectionPlaceholderProps): ReactElement {
  return (
    <>
      <PageHeader title={title} context={`${section} · not yet built`} />
      <EmptyState
        title={`${section} screens arrive in a later stage`}
        guidance={`Planned: ${planned} This stage establishes only the design system and shell.`}
      />
    </>
  );
}
