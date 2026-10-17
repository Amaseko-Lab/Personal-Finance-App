package app.meridian.finance;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONArray;
import org.json.JSONObject;

/** One local reminder, always derived from the app-private queue. No push service. */
final class CaptureNotifications {
    static final String CHANNEL = "meridian_purchases_to_confirm";
    static final String OPEN_CAPTURE = "app.meridian.finance.OPEN_CAPTURED_SPENDING";
    private static final int ID = 62;

    private CaptureNotifications() {}

    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Purchases to confirm", NotificationManager.IMPORTANCE_DEFAULT);
            context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    static boolean granted(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = context.getSystemService(NotificationManager.class).getNotificationChannel(CHANNEL);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        return true;
    }

    /** A reminder exists only while alerts are queued and the person has not turned reminders off in Meridian. */
    static boolean shouldShow(int queued, boolean remindersEnabled) {
        return queued > 0 && remindersEnabled;
    }

    /** Called while holding CaptureQueue's lock, so add/remove cannot publish a stale count. */
    static void update(Context context, JSONArray alerts) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (!shouldShow(alerts.length(), CaptureQueue.remindersEnabled(context))) {
            manager.cancel(ID); // Also clears a reminder already showing when reminders are turned off.
            return;
        }
        createChannel(context);
        if (!granted(context)) return; // Capture works even if posting permission is denied.
        JSONObject alert = alerts.optJSONObject(0);
        CaptureNotificationText summary = CaptureNotificationText.describe(alerts.length(),
            alert == null ? "" : alert.optString("packageName"),
            alert == null ? "" : alert.optString("title"),
            alert == null ? "" : alert.optString("text"));
        Intent intent = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(OPEN_CAPTURE, true);
        PendingIntent tap = PendingIntent.getActivity(context, ID, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            manager.notify(ID, new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_capture_notification)
                .setContentTitle(summary.title)
                .setContentText(summary.body)
                .setContentIntent(tap)
                .setNumber(alerts.length())
                .setOnlyAlertOnce(true)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .build());
        } catch (SecurityException ignored) {
            // Permission can be revoked between the check and notify; the alert remains queued.
        }
    }
}
