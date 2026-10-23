// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { hideOthers } from '../../security/aria-hidden';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('aria-hidden wrapper', () => {
  it('makes what it hides inert as well, keeps live regions reachable, and undoes both', () => {
    document.body.innerHTML = `
      <div id="app"><button id="behind">Behind</button><p id="live" aria-live="polite">August 2026</p></div>
      <div id="already" inert></div>
      <div id="portal"><div id="surface" role="listbox"></div></div>`;
    const byId = (id: string): HTMLElement => document.getElementById(id)!;

    const undo = hideOthers(byId('surface'));
    // The app is not hidden as a whole (it holds a live region); its other children are.
    expect(byId('app').hasAttribute('inert')).toBe(false);
    expect(byId('behind').getAttribute('aria-hidden')).toBe('true');
    expect(byId('behind').hasAttribute('inert')).toBe(true);
    expect(byId('live').hasAttribute('aria-hidden')).toBe(false);
    expect(byId('live').hasAttribute('inert')).toBe(false);
    expect(byId('portal').hasAttribute('inert')).toBe(false);
    expect(byId('surface').hasAttribute('inert')).toBe(false);

    undo();
    expect(byId('behind').hasAttribute('aria-hidden')).toBe(false);
    expect(byId('behind').hasAttribute('inert')).toBe(false);
    // Inert set by someone else stays.
    expect(byId('already').hasAttribute('inert')).toBe(true);
  });
});
