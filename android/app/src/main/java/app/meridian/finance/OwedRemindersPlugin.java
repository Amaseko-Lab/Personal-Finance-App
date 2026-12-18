package app.meridian.finance;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;

/** The web layer's view of money owed reminders (see src/app/owed/reminders.ts). */
@CapacitorPlugin(name = "OwedReminders", permissions = {
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class OwedRemindersPlugin extends Plugin {

    @Override
    public void load() {
        OwedReminders.createChannel(getContext());
        openMoneyOwed(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        openMoneyOwed(intent);
    }

    private void openMoneyOwed(Intent intent) {
        if (intent == null || !intent.getBooleanExtra(OwedReminders.OPEN_OWED, false)) return;
        intent.removeExtra(OwedReminders.OPEN_OWED);
        // Retained for cold starts until the router subscribes; warm taps arrive immediately.
        notifyListeners("owedReminderTap", new JSObject(), true);
    }

    /** Replace every scheduled reminder with `reminders` ({ id, at, title, body }). */
    @PluginMethod
    public void sync(PluginCall call) {
        JSONArray reminders = call.getArray("reminders");
        OwedReminders.replace(getContext(), reminders == null ? new JSONArray() : reminders);
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("notificationsGranted", OwedReminders.granted(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (OwedReminders.granted(getContext())) {
            granted(call);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getPermissionState("notifications") != PermissionState.GRANTED
                && getPermissionState("notifications") != PermissionState.DENIED) {
            requestPermissionForAlias("notifications", call, "notificationsResult");
        } else {
            // Permanently denied or blocked: Android owns the switch, so open its page for Meridian.
            Intent settings;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                settings = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
                if (NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
                    settings.setAction(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
                    settings.putExtra(Settings.EXTRA_CHANNEL_ID, OwedReminders.CHANNEL);
                }
            } else {
                settings = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    android.net.Uri.parse("package:" + getContext().getPackageName()));
            }
            getActivity().startActivity(settings);
            granted(call);
        }
    }

    @PermissionCallback
    private void notificationsResult(PluginCall call) {
        granted(call);
    }

    private void granted(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", OwedReminders.granted(getContext()));
        call.resolve(result);
    }
}
