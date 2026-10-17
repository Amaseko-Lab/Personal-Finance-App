import { beforeEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  status: vi.fn(), list: vi.fn(), remove: vi.fn(), openAccessSettings: vi.fn(),
  requestNotifications: vi.fn(), checkNotifications: vi.fn(), setRemindersEnabled: vi.fn(), addListener: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true }, registerPlugin: () => bridge }));
import { nativeCaptureQueue, onCaptureNotificationTap } from '../../capture/native';

beforeEach(() => vi.resetAllMocks());
describe('native capture bridge', () => {
  it.each([true, false])('keeps posting permission separate from listener access: %s', async (granted) => {
    bridge.status.mockResolvedValue({ accessGranted: true, notificationsGranted: granted, queued: 2 });
    expect(await nativeCaptureQueue.status()).toMatchObject({ accessGranted: true, notificationsGranted: granted, queued: 2 });
  });
  it('requests posting permission only on demand', async () => {
    bridge.requestNotifications.mockResolvedValue({ granted: false });
    await nativeCaptureQueue.requestNotifications();
    expect(bridge.requestNotifications).toHaveBeenCalledOnce();
  });
  it.each([true, false])('reports whether Meridian reminders are on, separate from Android permission: %s', async (enabled) => {
    bridge.status.mockResolvedValue({ accessGranted: true, notificationsGranted: !enabled, remindersEnabled: enabled, queued: 0 });
    expect(await nativeCaptureQueue.status()).toMatchObject({ notificationsGranted: !enabled, remindersEnabled: enabled });
  });
  it('treats a missing reminder value as on, so existing installs keep their reminders', async () => {
    bridge.status.mockResolvedValue({ accessGranted: true, notificationsGranted: true, queued: 0 });
    expect((await nativeCaptureQueue.status()).remindersEnabled).toBe(true);
  });
  it.each([true, false])('sends the reminder choice to the device and nothing else: %s', async (enabled) => {
    bridge.setRemindersEnabled.mockResolvedValue(undefined);
    await nativeCaptureQueue.setRemindersEnabled(enabled);
    expect(bridge.setRemindersEnabled).toHaveBeenCalledOnce();
    expect(bridge.setRemindersEnabled).toHaveBeenCalledWith({ enabled });
    expect(bridge.requestNotifications).not.toHaveBeenCalled();
    expect(bridge.remove).not.toHaveBeenCalled();
  });
  it('subscribes to retained cold-start and live tap events with removable listeners', async () => {
    const callback = vi.fn();
    const remove = vi.fn();
    bridge.addListener.mockImplementation(async (_name, listener) => {
      listener({}); // Capacitor replays a retained cold-start tap when subscribed.
      return { remove };
    });
    const handle = await onCaptureNotificationTap(callback);
    expect(bridge.addListener).toHaveBeenCalledWith('captureNotificationTap', expect.any(Function));
    expect(callback).toHaveBeenCalledOnce();
    bridge.addListener.mock.calls[0]![1]({});
    expect(callback).toHaveBeenCalledTimes(2);
    await handle.remove();
    expect(remove).toHaveBeenCalledOnce();
  });
});
