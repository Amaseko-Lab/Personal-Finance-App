import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');

describe('Android manifest', () => {
  it('declares the camera permission the WebView needs for QR and receipt capture (#150)', () => {
    // Capacitor asks for CAMERA when the page calls getUserMedia; an undeclared permission is denied without a prompt.
    expect(manifest).toContain('<uses-permission android:name="android.permission.CAMERA" />');
    expect(manifest).toMatch(/<uses-feature android:name="android\.hardware\.camera" android:required="false" \/>/);
  });

  it('asks for no other new permissions', () => {
    const permissions = [...manifest.matchAll(/<uses-permission android:name="([^"]+)"/g)].map((m) => m[1]);
    expect(permissions.sort()).toEqual(['android.permission.CAMERA', 'android.permission.INTERNET', 'android.permission.POST_NOTIFICATIONS']);
  });
});
