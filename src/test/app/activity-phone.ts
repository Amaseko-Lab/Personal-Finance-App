/** Phone Activity (board: Activity + ActivityFilters): the ledger's other actions sit at the foot of "Filter and sort". */
import { screen, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

/** The header button that opens the sheet, where focus comes back after More actions. */
export const filterSortButton = (): HTMLElement => screen.getByRole('button', { name: 'Filter and sort' });

/** Opens "Filter and sort", then "More actions", and returns the More actions dialog. */
export async function openMoreActions(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(filterSortButton());
  await user.click(within(screen.getByRole('dialog', { name: 'Filter and sort' })).getByRole('button', { name: 'More actions' }));
  return screen.getByRole('dialog', { name: 'More actions' });
}
