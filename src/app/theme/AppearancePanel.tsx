/** Settings → Appearance (roadmap Stage 19): light, dark or match the device. */

import { useState, type ReactElement } from 'react';
import { readThemePreference, saveThemePreference, THEME_OPTIONS, type ThemePreference } from './theme';

export function AppearancePanel(): ReactElement {
  const [preference, setPreference] = useState<ThemePreference>(readThemePreference);
  return (
    <section className="settings-section" aria-labelledby="appearance-title">
      <h2 id="appearance-title">Appearance</h2>
      <fieldset className="settings-theme">
        <legend>Theme</legend>
        {THEME_OPTIONS.map((option) => (
          <label key={option.value} className="settings-theme__option">
            <input
              type="radio"
              name="theme"
              value={option.value}
              checked={preference === option.value}
              onChange={() => { setPreference(option.value); saveThemePreference(option.value); }}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <p className="settings-help">Saved on this device only.</p>
    </section>
  );
}
