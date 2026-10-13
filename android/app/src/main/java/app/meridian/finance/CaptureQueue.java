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

    static synchronized void refreshNotification(Context context) {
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
