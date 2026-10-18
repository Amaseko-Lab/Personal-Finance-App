/**
 * Settings → Appearance. Meridian is dark only (design round 3, owner
 * decision 2026-10-18), so there is no theme control; the accent colour and
 * text size choices arrive with the next design-round batch.
 */

import type { ReactElement } from 'react';

export function AppearancePanel(): ReactElement {
  return (
    <section className="settings-section" aria-labelledby="appearance-title">
      <h2 id="appearance-title">Appearance</h2>
      <p className="settings-help">Meridian uses one dark theme with high-contrast text on every device.</p>
    </section>
  );
}
