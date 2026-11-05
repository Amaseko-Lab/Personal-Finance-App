/**
 * Shell banner for sync states that need the person: sign in again, a
 * conflict to resolve, a changed recovery code, or a failure. Quiet states
 * (synced, syncing, off) show nothing here; Settings → Sync has the detail.
 */

import type { ReactElement } from 'react';
import { RefreshCw } from 'lucide-react';
import { Link } from 'react-router';
import { Button, Tooltip } from '../../components/ui';
import { beginGoogleSignIn } from '../../sync/google-auth';
import { useSync } from './SyncProvider';
import { reopenSyncConflictDialog } from './SyncConflictDialog';
import '../pwa/PwaStatus.css';

export function SyncStatusBanner(): ReactElement | null {
  const { engine, status } = useSync();
  if (engine === null || status === null) return null;

  const banner = (kind: string, tone: 'attention' | 'info', content: ReactElement): ReactElement => (
    <div
      className={`meridian-pwa-status meridian-pwa-status--${tone === 'attention' ? 'failure' : 'offline-ready'}`}
      data-testid="sync-status"
      data-sync-kind={kind}
      role="status"
      aria-live="polite"
    >
      {content}
    </div>
  );

  switch (status.phase) {
    case 'needs-sign-in':
      return banner(
        'needs-sign-in',
        'attention',
        <>
          <span>Sync paused. Sign in to Google again.</span>
          <Button size="sm" onClick={() => beginGoogleSignIn({ loginHint: status.googleEmail })}>
            Sign in again
          </Button>
        </>,
      );
    case 'conflict':
      return banner(
        'conflict',
        'attention',
        <>
          <span>Sync paused. Choose which copy to keep.</span>
          <Button size="sm" onClick={reopenSyncConflictDialog}>
            Choose
          </Button>
        </>,
      );
    case 'key-changed':
      return banner(
        'key-changed',
        'attention',
        <>
          <span>Recovery code changed on another device.</span>
          <Link className="meridian-btn meridian-btn--secondary meridian-btn--sm" to="/settings/sync">
            Enter code
          </Link>
        </>,
      );
    case 'error':
      return banner(
        'error',
        'attention',
        <>
          <span>Sync problem: {status.message}</span>
          <Tooltip content="Try sync again">
            <Button size="sm" className="meridian-pwa-status__icon" aria-label="Try sync again" onClick={() => void engine.sync()}>
              <RefreshCw size={18} aria-hidden={true} />
            </Button>
          </Tooltip>
        </>,
      );
    case 'offline':
      return status.pendingChanges
        ? banner('offline', 'info', <span>Your latest changes will sync when you’re back online.</span>)
        : null;
    default:
      return null;
  }
}
