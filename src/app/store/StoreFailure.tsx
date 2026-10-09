/**
 * What a page shows instead of its content when the Store is not open.
 *
 * Three cases, each in the app's voice (UX_RULES §4, cause + fix), never
 * leading with raw exception text:
 *
 *  - open in another tab (`DatabaseInUseError`): not a failure. The app runs
 *    in one tab at a time; "Use here" asks the other tab to hand it over.
 *  - no private on-device storage (`StorageUnavailableError`): its message is
 *    already written for the reader (`OPFS_UNAVAILABLE_MESSAGE`).
 *  - anything else: a plain message and a retry; the technical detail sits
 *    behind a disclosure for bug reports.
 */

import type { ReactElement } from 'react';
import { Button, EmptyState, ErrorNote } from '../../components/ui';
import { isDatabaseInUseError, isStorageUnavailableError, type DatabaseInUseReason } from '../../store';
import type { StoreRetry } from './StoreProvider';

const IN_USE_COPY: Readonly<Record<DatabaseInUseReason, { readonly title: string; readonly guidance: string }>> = {
  elsewhere: {
    title: 'Meridian is open in another tab',
    guidance: 'It runs in one tab at a time. Switch to that tab, or use Meridian here instead.',
  },
  'handed-over': {
    title: 'Meridian is now open in another tab',
    guidance: 'Carry on in that tab, or use Meridian here instead.',
  },
  'no-response': {
    title: 'Meridian is still open in another tab',
    guidance: 'That tab didn’t let go. Close it, then use Meridian here.',
  },
};

export interface StoreFailureProps {
  readonly error: Error;
  readonly retry: StoreRetry;
}

export function StoreFailure({ error, retry }: StoreFailureProps): ReactElement {
  if (isDatabaseInUseError(error)) {
    const copy = IN_USE_COPY[error.reason] ?? IN_USE_COPY.elsewhere;
    return (
      <div className="meridian-store-state" role="status" data-testid="store-in-use">
        <EmptyState
          title={copy.title}
          guidance={copy.guidance}
          action={
            <Button variant="primary" onClick={() => retry({ takeover: true })}>
              Use here
            </Button>
          }
        />
      </div>
    );
  }

  const storageUnavailable = isStorageUnavailableError(error);
  return (
    <div className="meridian-store-state">
      <ErrorNote
        title="Your local database could not be opened"
        detail={
          storageUnavailable ? (
            `${error.message} Nothing has been written or lost.`
          ) : (
            <>
              Nothing has been written or lost. Try again, or reload the page.
              <details className="meridian-store-state__technical">
                <summary>Technical details</summary>
                <code>{`${error.name}: ${error.message}`}</code>
              </details>
            </>
          )
        }
      />
      <div className="meridian-store-state__actions">
        <Button variant="secondary" onClick={() => retry()}>
          Try again
        </Button>
      </div>
    </div>
  );
}
