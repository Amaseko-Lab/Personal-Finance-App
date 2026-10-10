/**
 * What a page shows instead of its content when the Store is not open.
 *
 * Five cases, each in the app's voice (UX_RULES §4, cause + fix), never
 * leading with raw exception text:
 *
 *  - open in another tab (`DatabaseInUseError`): not a failure. The app runs
 *    in one tab at a time; "Use here" asks the other tab to hand it over.
 *  - no private on-device storage (`StorageUnavailableError`): its message is
 *    already written for the reader (`OPFS_UNAVAILABLE_MESSAGE`).
 *  - the data recorded on this device is gone (`DatabaseMissingError`): the
 *    app has not replaced it with an empty database. Starting again empty
 *    (then restoring a backup) is offered only behind a confirmation.
 *  - the database files could not be read (`DatabaseUnreadableError`): they
 *    were left as they are; a retry, with what to check first.
 *  - anything else: a plain message and a retry; the technical detail sits
 *    behind a disclosure for bug reports.
 */

import { useState, type ReactElement } from 'react';
import { Button, EmptyState, ErrorNote } from '../../components/ui';
import {
  isDatabaseInUseError,
  isDatabaseMissingError,
  isDatabaseTooNewError,
  isDatabaseUnreadableError,
  isStorageUnavailableError,
  type DatabaseInUseReason,
} from '../../store';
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
          headingLevel="h1"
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

  if (isDatabaseMissingError(error)) return <DatabaseMissing error={error} retry={retry} />;

  if (isDatabaseTooNewError(error)) {
    // Trying again cannot help: only a newer copy of the app can read this data.
    return (
      <div className="meridian-store-state" data-testid="store-too-new">
        <ErrorNote
          title="Your data was saved by a newer version of Meridian"
          headingLevel="h1"
          detail={
            <>
              This copy of Meridian is out of date and can’t read it. Nothing has been changed. Reload to get the
              latest version.
              <TechnicalDetails error={error} />
            </>
          }
        />
        <div className="meridian-store-state__actions">
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </div>
      </div>
    );
  }

  if (isDatabaseUnreadableError(error)) {
    return (
      <div className="meridian-store-state" data-testid="store-unreadable">
        <ErrorNote
          title="Your local database could not be opened"
          headingLevel="h1"
          detail={
            <>
              {error.message} Close any other Meridian tabs or windows, then try again. If this keeps happening,
              check that the device has free storage space.
              <TechnicalDetails error={error} />
            </>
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

  const storageUnavailable = isStorageUnavailableError(error);
  return (
    <div className="meridian-store-state">
      <ErrorNote
        title="Your local database could not be opened"
          headingLevel="h1"
        detail={
          storageUnavailable ? (
            `${error.message} Nothing has been written or lost.`
          ) : (
            <>
              Nothing has been written or lost. Try again, or reload the page.
              <TechnicalDetails error={error} />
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

/**
 * The data this device recorded is gone. Never offered as a one-click action:
 * starting again empty is a second, confirmed step, because it cannot bring
 * the missing data back.
 */
function DatabaseMissing({ error, retry }: StoreFailureProps): ReactElement {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="meridian-store-state" data-testid="store-missing">
      <ErrorNote
        title="Meridian can’t find your data on this device"
          headingLevel="h1"
        detail={
          <>
            {error.message} If this site’s data was cleared, or this is a different browser or profile, your data
            isn’t here. If you have a backup file, start with an empty database and restore it in Settings.
            <TechnicalDetails error={error} />
          </>
        }
      />
      <div className="meridian-store-state__actions">
        {confirming ? (
          <>
            <p>Starting with an empty database can’t bring the missing data back.</p>
            <Button variant="destructive" onClick={() => retry({ startFresh: true })}>
              Start with an empty database
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={() => retry()}>
              Try again
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(true)}>
              Start again…
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** The raw error (and the worker's report, when there is one) for bug reports. */
function TechnicalDetails({ error }: { readonly error: Error }): ReactElement {
  const cause = error.cause instanceof Error ? `
${error.cause.message}` : '';
  return (
    <details className="meridian-store-state__technical">
      <summary>Technical details</summary>
      <code>{`${error.name}: ${error.message}${cause}`}</code>
    </details>
  );
}
