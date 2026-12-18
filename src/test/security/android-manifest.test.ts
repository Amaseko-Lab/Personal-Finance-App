import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');

describe('Android manifest', () => {
  it('declares the camera permission the WebView needs for QR and receipt capture (#150)', () => {
    // Capacitor asks for CAMERA when the page calls getUserMedia; an undeclared permission is denied without a prompt.
    expect(manifest).toContain('<uses-permission android:name="android.permission.CAMERA" />');
    expect(manifest).toMatch(/<uses-feature android:name="android\.hardware\.camera" android:required="false" \/>/);
  });

  it('declares USE_BIOMETRIC for App lock, a normal permission with no prompt at install', () => {
    // AppLockPlugin shows Android's own fingerprint or face prompt; without it the prompt can't use biometrics.
    expect(manifest).toContain('<uses-permission android:name="android.permission.USE_BIOMETRIC" />');
  });

  it('declares RECEIVE_BOOT_COMPLETED so money owed reminders survive a restart, a normal permission with no prompt', () => {
    expect(manifest).toContain('<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />');
    // The receiver is not exported: only the system and Meridian's own alarms reach it.
    expect(manifest).toMatch(/android:name="\.OwedReminderReceiver"\s+android:exported="false"/);
  });

  it('asks for no other new permissions', () => {
    const permissions = [...manifest.matchAll(/<uses-permission android:name="([^"]+)"/g)].map((m) => m[1]);
    expect(permissions.sort()).toEqual([
      'android.permission.CAMERA', 'android.permission.INTERNET', 'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED', 'android.permission.USE_BIOMETRIC',
    ]);
  });
});

describe('Android shell, keyboard and Back (design audit A01, A02, A09)', () => {
  const main = readFileSync('android/app/src/main/java/app/meridian/finance/MainActivity.java', 'utf8');
  const styles = readFileSync('android/app/src/main/res/values/styles.xml', 'utf8');

  it('resizes the window for the keyboard so the tab bar, Save and Create account are not covered', () => {
    expect(manifest).toMatch(/android:windowSoftInputMode="adjustResize"/);
  });

  it('asks the page to handle Back before going back in history or exiting', () => {
    expect(main).toContain('OnBackPressedCallback');
    expect(main).toContain('window.__meridianHandleBack');
    expect(main).toContain('canGoBack()');
  });

  it('themes the system bars and the window behind them dark, like the page', () => {
    expect(styles).toContain('android:windowBackground');
    expect(styles).toContain('android:statusBarColor');
    expect(styles).toContain('android:navigationBarColor');
    expect(main).toContain('setAppearanceLightStatusBars(false)');
    expect(main).toContain('setAppearanceLightNavigationBars(false)');
  });
});

describe('Android resource XML', () => {
  // aapt rejects "--" inside an XML comment, which fails the Android build.
  it('has no "--" inside any comment', () => {
    for (const file of [
      'android/app/src/main/AndroidManifest.xml',
      'android/app/src/main/res/values/colors.xml',
      'android/app/src/main/res/values/styles.xml',
    ]) {
      const xml = readFileSync(file, 'utf8');
      for (const [, body = ''] of xml.matchAll(/<!--([\s\S]*?)-->/g)) {
        expect(body, `${file}: ${body.trim()}`).not.toContain('--');
      }
    }
  });
});
