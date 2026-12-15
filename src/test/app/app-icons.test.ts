// The app icons come from the logo pack (meridian-ds/logo): the website, the installed web app and the
// Android launcher, splash and status bar icon all use the indigo Meridian mark.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(path, 'utf8');
const res = 'android/app/src/main/res';
const MARK = 'M 578 822 L 660 822 Q 680 822 695 805 L 878 568';

describe('App icons use the Meridian logo', () => {
  it('serves the dark logo icon as the website favicon', () => {
    expect(read('public/icons/favicon.svg')).toBe(read('meridian-ds/logo/meridian-icon-dark.svg'));
  });

  it('gives the Android launcher and splash the logo tile colour', () => {
    expect(read(`${res}/values/ic_launcher_background.xml`)).toContain('<color name="ic_launcher_background">#161A47</color>');
  });

  it('draws the Meridian mark on the Android 12+ splash and in the status bar', () => {
    for (const file of ['drawable/ic_splash_icon.xml', 'drawable/ic_capture_notification.xml']) {
      expect(read(`${res}/${file}`), file).toContain(MARK);
    }
  });
});
