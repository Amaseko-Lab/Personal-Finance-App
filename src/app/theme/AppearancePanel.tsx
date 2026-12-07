/**
 * Settings → Appearance (design round 3). Meridian is dark only, so there is
 * no theme control; the person chooses the accent colour and the text size.
 * Both are saved on this device only (not in backups or sync) and apply at
 * once, so the whole app is the live preview; the small preview here shows
 * what the accent colours, and the sample line shows the text size.
 */

import { useState, type ReactElement } from 'react';
import { ArrowUp, Check } from 'lucide-react';
import { ACCENT_OPTIONS, readAccentPreference, saveAccentPreference, type AccentPreference } from './accent';
import { readTextSizePreference, saveTextSizePreference, TEXT_SIZE_OPTIONS, type TextSizePreference } from './text-size';
import { useIsPhone } from '../shell/useIsPhone';
import './AppearancePanel.css';

export function AppearancePanel(): ReactElement {
  const [accent, setAccent] = useState<AccentPreference>(readAccentPreference);
  const [textSize, setTextSize] = useState<TextSizePreference>(readTextSizePreference);
  const phone = useIsPhone();
  const sizeLabel = TEXT_SIZE_OPTIONS.find((option) => option.value === textSize)?.label ?? 'Medium';

  return (
    <section className="settings-section appearance m-card" aria-labelledby="appearance-title">
      <h2 id="appearance-title">Appearance</h2>

      <fieldset className="appearance__group">
        <legend>Accent colour</legend>
        {!phone && <p className="settings-help" id="accent-help">
          Colours buttons, links, the selected page and goal progress. Money colours stay the same so numbers keep their meaning.
        </p>}
        <div className="appearance__options appearance__options--accent">
          {ACCENT_OPTIONS.map((option) => (
            <label key={option.value} className="appearance__option">
              <input
                type="radio"
                name="accent"
                value={option.value}
                checked={accent === option.value}
                {...(phone ? {} : { 'aria-describedby': 'accent-help' })}
                onChange={() => { setAccent(option.value); saveAccentPreference(option.value); }}
              />
              <span className={`appearance__swatch appearance__swatch--${option.value}`} aria-hidden="true" />
              <span className="appearance__name">{option.label}</span>
              {accent === option.value && <Check className="appearance__check" size={18} strokeWidth={2.6} aria-hidden="true" data-check="" />}
            </label>
          ))}
        </div>
        {!phone && <div className="appearance__preview" data-testid="accent-preview" aria-hidden="true">
          <span className="appearance__preview-nav" data-preview="nav">Overview</span>
          <span className="appearance__preview-button" data-preview="button">Save</span>
          <span className="appearance__preview-meter" data-preview="meter"><span /></span>
          <span className="appearance__preview-amount" data-preview="amount">
            <ArrowUp size={16} strokeWidth={2.6} />+10.00
          </span>
        </div>}
      </fieldset>

      <fieldset className="appearance__group">
        <legend>Text size</legend>
        <div className="appearance__options appearance__options--size">
          {TEXT_SIZE_OPTIONS.map((option) => (
            <label key={option.value} className="appearance__option">
              <input
                type="radio"
                name="text-size"
                value={option.value}
                checked={textSize === option.value}
                onChange={() => { setTextSize(option.value); saveTextSizePreference(option.value); }}
              />
              <span className="appearance__name" data-size-label="" style={{ fontSize: `${option.bodyPx}px` }}>{option.label}</span>
              {textSize === option.value && <Check className="appearance__check" size={18} strokeWidth={2.6} aria-hidden="true" data-check="" />}
            </label>
          ))}
        </div>
        <p className="appearance__sample" data-testid="text-size-preview">
          {sizeLabel} text: Your groceries are on track this month.
        </p>
      </fieldset>

      {!phone && <p className="settings-help">Saved on this device.</p>}
    </section>
  );
}
