/**
 * The Investments page data hook (Stage 15), modelled on `useGoals`:
 * one `loadInvestments` per load, guarded by a request identity; every write
 * goes through the command layer and is followed by one authoritative reload;
 * a data-revision bump (restore) re-reads the Store.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Store } from '../../store';
import { useDataRevision } from '../store/data-revision';
import {
  InvestmentInputError,
  deleteHolding,
  deletePrice,
  saveHolding,
  savePrice,
  type HoldingInput,
  type InvestmentField,
  type PriceInput,
} from './commands';
import { loadInvestments, type InvestmentsModel } from './query';

/** Outcome of a write: success, or a message (tied to a field when the input was at fault). */
export type WriteResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string; readonly field?: InvestmentField };

export interface InvestmentsData {
  readonly model: InvestmentsModel | null;
  readonly loading: boolean;
  readonly error: Error | null;
  readonly retry: () => void;
  readonly saveHolding: (input: HoldingInput) => Promise<WriteResult>;
  readonly deleteHolding: (id: string) => Promise<WriteResult>;
  readonly savePrice: (input: PriceInput) => Promise<WriteResult>;
  readonly deletePrice: (holdingId: string, date: string) => Promise<WriteResult>;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error('Unknown investments error');
}

export function useInvestments(store: Store): InvestmentsData {
  const [model, setModel] = useState<InvestmentsModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestId = useRef(0);
  const revision = useDataRevision();

  const load = useCallback(async (): Promise<void> => {
    const current = requestId.current + 1;
    requestId.current = current;
    setLoading(true);
    setError(null);
    try {
      const next = await loadInvestments(store);
      if (current !== requestId.current) return;
      setModel(next);
    } catch (caught) {
      if (current !== requestId.current) return;
      setModel(null);
      setError(asError(caught));
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    void load();
  }, [load, revision, attempt]);

  const write = useCallback(
    async (action: () => Promise<unknown>): Promise<WriteResult> => {
      try {
        await action();
      } catch (caught) {
        if (caught instanceof InvestmentInputError) {
          return { ok: false, message: caught.message, field: caught.field };
        }
        return { ok: false, message: asError(caught).message };
      }
      await load();
      return { ok: true };
    },
    [load],
  );

  return {
    model,
    loading,
    error,
    retry: () => setAttempt((n) => n + 1),
    saveHolding: (input) => write(() => saveHolding(store, input)),
    deleteHolding: (id) => write(() => deleteHolding(store, id)),
    savePrice: (input) => write(() => savePrice(store, input)),
    deletePrice: (holdingId, date) => write(() => deletePrice(store, holdingId, date)),
  };
}
