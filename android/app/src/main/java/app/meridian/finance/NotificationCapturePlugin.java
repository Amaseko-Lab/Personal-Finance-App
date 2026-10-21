package app.meridian.finance;

import android.Manifest;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import org.json.JSONException;
import java.util.HashSet;
import java.util.Set;

/** The web layer's view of the capture queue (see src/capture/native.ts). */
@CapacitorPlugin(name = "NotificationCapture", permissions = {
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class NotificationCapturePlugin extends Plugin {

    @Override
    public void load() {
        CaptureNotifications.createChannel(getContext());
        openCapturedSpending(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        openCapturedSpending(intent);
    }

    private void openCapturedSpending(Intent intent) {
        if (intent == null || !intent.getBooleanExtra(CaptureNotifications.OPEN_CAPTURE, false)) return;
        intent.removeExtra(CaptureNotifications.OPEN_CAPTURE);
        // Retained for cold starts until the router subscribes; warm taps arrive immediately.
        notifyListeners("captureNotificationTap", new JSObject(), true);
    }

    @PluginMethod
    public void checkNotifications(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", CaptureNotifications.granted(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (CaptureNotifications.granted(getContext())) {
            checkNotifications(call);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getPermissionState("notifications") != PermissionState.GRANTED
                && getPermissionState("notifications") != PermissionState.DENIED) {
            requestPermissionForAlias("notifications", call, "notificationsResult");
        } else {
            // Permanently denied, app-wide blocked, or channel blocked: Android owns these switches.
            Intent settings = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
                settings.setAction(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
                settings.putExtra(Settings.EXTRA_CHANNEL_ID, CaptureNotifications.CHANNEL);
            }
            // ACTION_APP_NOTIFICATION_SETTINGS was added in API 26; use App info on API 24/25.
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                settings = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    android.net.Uri.parse("package:" + getContext().getPackageName()));
            }
            getActivity().startActivity(settings);
            checkNotifications(call);
        }
    }

    @PermissionCallback
    private void notificationsResult(PluginCall call) {
        CaptureQueue.refreshNotification(getContext());
        checkNotifications(call);
    }

    @Override
    protected void handleOnResume() {
        CaptureQueue.refreshNotification(getContext());
    }

    private boolean accessGranted() {
        return NotificationManagerCompat.getEnabledListenerPackages(getContext()).contains(getContext().getPackageName());
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("accessGranted", accessGranted());
        result.put("notificationsGranted", CaptureNotifications.granted(getContext()));
        result.put("remindersEnabled", CaptureQueue.remindersEnabled(getContext()));
        result.put("queued", CaptureQueue.list(getContext()).length());
        result.put("lastCaptureAt", CaptureQueue.lastCaptureAt(getContext()));
        result.put("listenerConnectedAt", CaptureQueue.listenerConnectedAt(getContext()));
        call.resolve(result);
    }

    /** Meridian's own on/off for the purchase reminder. Android's notification permission still applies on top. */
    @PluginMethod
    public void setRemindersEnabled(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        if (enabled == null) {
            call.reject("enabled is required");
            return;
        }
        CaptureQueue.setRemindersEnabled(getContext(), enabled);
        call.resolve();
    }

    @PluginMethod
    public void list(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("alerts", new JSArray(CaptureQueue.list(getContext()).toString()));
            call.resolve(result);
        } catch (JSONException e) {
            call.reject("The capture queue could not be read.");
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        JSArray ids = call.getArray("ids");
        if (ids == null) {
            call.reject("ids is required");
            return;
        }
        Set<String> set = new HashSet<>();
        JSONArray array = ids;
        for (int i = 0; i < array.length(); i++) {
            String id = array.optString(i, null);
            if (id != null) set.add(id);
        }
        CaptureQueue.remove(getContext(), set);
        call.resolve();
    }

    @PluginMethod
    public void openAccessSettings(PluginCall call) {
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS);
            intent.putExtra(
                Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                new ComponentName(getContext(), NotificationCaptureListener.class).flattenToString()
            );
        } else {
            intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
        } catch (RuntimeException e) {
            getContext().startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        call.resolve();
    }
}
