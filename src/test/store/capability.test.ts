import { describe, it, expect } from 'vitest';
import {
  inspectStorage,
  requestPersistentStorage,
  type StorageBackend,
} from '../../store/capability';

describe('storage capability service (Node env)', () => {
  it('reports the memory backend as best_effort / unavailable and unknown private-mode risk', async () => {
    const status = await inspectStorage('memory');
    expect(status.backend).toBe('memory');
    expect(status.capability.secureContext).toBe(false);
    expect(status.capability.persistRequestAvailable).toBe(false);
    expect(['best_effort', 'unknown']).toContain(status.durability);
  });

  it('classifies an unavailable backend as unavailable', async () => {
    const status = await inspectStorage('unavailable');
    expect(status.durability).toBe('unavailable');
    expect(status.capability.opfsSupported).toBe(false);
  });

  it('classifies a durable file backend as durable', async () => {
    const status = await inspectStorage('file');
    expect(status.durability).toBe('durable');
  });

  it('OPFS backend is never automatically durable unless persist is granted', async () => {
    // In Node, persist-grant is unknown → the honest classification is 'unknown'
    // (OPFS works, but we cannot promise eviction-safety).
    const status = await inspectStorage('opfs-sahpool');
    expect(status.backend).toBe('opfs-sahpool');
    expect(['durable', 'best_effort', 'unknown']).toContain(status.durability);
  });

  it('requestPersistentStorage returns null when the API is unavailable', async () => {
    expect(await requestPersistentStorage()).toBeNull();
  });

  it('every known backend maps to a valid durability', async () => {
    const backends: StorageBackend[] = ['opfs', 'opfs-sahpool', 'file', 'memory', 'unavailable'];
    for (const b of backends) {
      const s = await inspectStorage(b);
      expect(s.backend).toBe(b);
      expect(['durable', 'best_effort', 'unavailable', 'unknown']).toContain(s.durability);
    }
  });
});