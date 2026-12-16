/**
 * The Note and receipt photo kept with one transaction, read when its details
 * open. Re-read when `revision` changes (an edit or a restore).
 */

import { useEffect, useState } from 'react';
import type { TransactionAttachment } from '../../domain/ledger';
import type { Store } from '../../store';

export function useTransactionAttachment(store: Store, transactionId: string | null, revision: unknown): TransactionAttachment | undefined {
  const [attachment, setAttachment] = useState<TransactionAttachment | undefined>(undefined);
  useEffect(() => {
    setAttachment(undefined);
    if (transactionId === null) return undefined;
    let live = true;
    store.transactionAttachments.get(transactionId).then(
      (found) => { if (live) setAttachment(found); },
      () => { if (live) setAttachment(undefined); },
    );
    return () => { live = false; };
  }, [store, transactionId, revision]);
  return attachment;
}
