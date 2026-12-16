package app.meridian.finance;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.Set;

/**
 * App-private queue of captured bank alerts, kept until the person confirms or
 * dismisses them in the app. Stored in the app's own SharedPreferences: no
 * other app can read it, it is excluded from Android backup
 * (allowBackup="false"), and nothing here uses the network.
 */
final class CaptureQueue {
    private static final String PREFS = "meridian_capture";
    private static final String KEY_ALERTS = "alerts";
    private static final String KEY_LAST_CAPTURE = "lastCaptureAt";
    private static final String KEY_CONNECTED = "listenerConnectedAt";
    private static final String KEY_REMINDERS = "remindersEnabled";
    private static final String KEY_DISMISSED = "dismissed";
    private static final String KEY_DISMISSED_AT = "dismissedAt";
    /** A cap so a misbehaving app cannot grow the queue without bound. */
    private static final int MAX_ALERTS = 500;

    private CaptureQueue() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized JSONArray list(Context context) {
        try {
            return new JSONArray(prefs(context).getString(KEY_ALERTS, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** Add an alert unless one with the same id is already queued (Android re-posts updated notifications). */
    static synchronized void add(Context context, JSONObject alert) {
        JSONArray alerts = list(context);
        String id = alert.optString("id");
        for (int i = 0; i < alerts.length(); i++) {
            JSONObject existing = alerts.optJSONObject(i);
            if (existing != null && id.equals(existing.optString("id"))) return;
        }
        alerts.put(alert);
        while (alerts.length() > MAX_ALERTS) alerts.remove(0);
        prefs(context).edit()
            .putString(KEY_ALERTS, alerts.toString())
            .putLong(KEY_LAST_CAPTURE, System.currentTimeMillis())
            .apply();
        CaptureNotifications.update(context, alerts);
    }

    static synchronized void remove(Context context, Set<String> ids) {
        JSONArray alerts = list(context);
        JSONArray kept = new JSONArray();
        for (int i = 0; i < alerts.length(); i++) {
            JSONObject alert = alerts.optJSONObject(i);
            if (alert != null && !ids.contains(alert.optString("id"))) kept.put(alert);
        }
        prefs(context).edit().putString(KEY_ALERTS, kept.toString()).apply();
        CaptureNotifications.update(context, kept);
    }

    /**
     * "Not a purchase" from the notification: remove these alerts and keep them,
     * and only them, for Undo. Returns the alerts removed.
     */
    static synchronized JSONArray dismiss(Context context, Set<String> ids) {
        JSONArray alerts = list(context);
        JSONArray kept = new JSONArray();
        JSONArray removed = new JSONArray();
        for (int i = 0; i < alerts.length(); i++) {
            JSONObject alert = alerts.optJSONObject(i);
            if (alert == null) continue;
            if (ids.contains(alert.optString("id"))) removed.put(alert); else kept.put(alert);
        }
        prefs(context).edit()
            .putString(KEY_ALERTS, kept.toString())
            .putString(KEY_DISMISSED, removed.toString())
            .putLong(KEY_DISMISSED_AT, System.currentTimeMillis())
            .apply();
        CaptureNotifications.update(context, kept);
        return removed;
    }

    /** Undo the last "Not a purchase" while its notice can still be up; ids must match what was kept. */
    static synchronized void undoDismiss(Context context, Set<String> ids) {
        SharedPreferences prefs = prefs(context);
        long at = prefs.getLong(KEY_DISMISSED_AT, 0L);
        JSONArray kept;
        try {
            kept = new JSONArray(prefs.getString(KEY_DISMISSED, "[]"));
        } catch (JSONException e) {
            kept = new JSONArray();
        }
        prefs.edit().remove(KEY_DISMISSED).remove(KEY_DISMISSED_AT).apply();
        if (!undoAllowed(at, System.currentTimeMillis())) return;
        JSONArray alerts = list(context);
        for (int i = 0; i < kept.length(); i++) {
            JSONObject alert = kept.optJSONObject(i);
            if (alert == null || !ids.contains(alert.optString("id"))) continue;
            boolean present = false;
            for (int j = 0; j < alerts.length(); j++) {
                JSONObject existing = alerts.optJSONObject(j);
                if (existing != null && alert.optString("id").equals(existing.optString("id"))) present = true;
            }
            if (!present) alerts.put(alert);
        }
        prefs.edit().putString(KEY_ALERTS, alerts.toString()).apply();
        CaptureNotifications.update(context, alerts);
    }

    /** Undo works while the notice is up, with a little slack for a late tap. */
    static boolean undoAllowed(long dismissedAt, long now) {
        return dismissedAt > 0 && now >= dismissedAt && now - dismissedAt <= CaptureNotifications.UNDO_MS + 5_000L;
    }

    static synchronized void refreshNotification(Context context) {
        CaptureNotifications.update(context, list(context));
    }

    /**
     * Whether Meridian may post its purchase reminder. A device-only preference:
     * never in the ledger, backups or sync. Nothing is stored until the person
     * changes it, so existing installs keep reminders on.
     */
    static boolean remindersEnabled(Context context) {
        return prefs(context).getBoolean(KEY_REMINDERS, true);
    }

    /** Store the choice and re-publish (or clear) the reminder from the queue, under the same lock as add/remove. */
    static synchronized void setRemindersEnabled(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_REMINDERS, enabled).apply();
        CaptureNotifications.update(context, list(context));
    }

    static long lastCaptureAt(Context context) {
        return prefs(context).getLong(KEY_LAST_CAPTURE, 0L);
    }

    static long listenerConnectedAt(Context context) {
        return prefs(context).getLong(KEY_CONNECTED, 0L);
    }

    static void markConnected(Context context) {
        prefs(context).edit().putLong(KEY_CONNECTED, System.currentTimeMillis()).apply();
    }
}
