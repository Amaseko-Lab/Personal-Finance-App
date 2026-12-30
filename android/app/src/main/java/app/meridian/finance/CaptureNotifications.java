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
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Local reminders, always derived from the app-private queue. No push service.
 *
 * As on the board: the oldest purchase gets its own notification ("SGD 9.45
 * at McDonald's") with Review and "Not a purchase"; any others share one
 * "2 more purchases to confirm". "Not a purchase" takes that purchase's alerts
 * off the queue and leaves a short "Dismissed" notice with Undo.
 */
final class CaptureNotifications {
    static final String CHANNEL = "meridian_purchases_to_confirm";
    static final String OPEN_CAPTURE = "app.meridian.finance.OPEN_CAPTURED_SPENDING";
    private static final int ID = 62;
    private static final int ID_MORE = 63;
    static final int ID_DISMISSED = 64;
    /** How long "Dismissed … Undo" stays up. */
    static final long UNDO_MS = 30_000L;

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

    /** The reading to show for a purchase: the bank's own alert names the shop best, so prefer it over Google Wallet's. */
    static CaptureNotificationText.Reading bestReading(List<CaptureNotificationText.Reading> readings, List<String> packages, List<Integer> group) {
        CaptureNotificationText.Reading fallback = null;
        for (int index : group) {
            CaptureNotificationText.Reading r = readings.get(index);
            if (r == null) continue;
            if (!NotificationCaptureListener.WALLET_PACKAGE.equals(packages.get(index))) return r;
            if (fallback == null) fallback = r;
        }
        return fallback;
    }

    private static PendingIntent open(Context context, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(OPEN_CAPTURE, true);
        return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent action(Context context, String action, int requestCode, String[] ids) {
        Intent intent = new Intent(context, CaptureActionReceiver.class).setAction(action)
            .putExtra(CaptureActionReceiver.EXTRA_IDS, ids);
        return PendingIntent.getBroadcast(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static NotificationCompat.Builder base(Context context) {
        return new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_capture_notification)
            .setColor(ContextCompat.getColor(context, R.color.meridian_indigo))
            .setOnlyAlertOnce(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE);
    }

    /** Called while holding CaptureQueue's lock, so add/remove cannot publish a stale count. */
    static void update(Context context, JSONArray alerts) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (!shouldShow(alerts.length(), CaptureQueue.remindersEnabled(context))) {
            manager.cancel(ID); // Also clears a reminder already showing when reminders are turned off.
            manager.cancel(ID_MORE);
            return;
        }
        createChannel(context);
        if (!granted(context)) return; // Capture works even if posting permission is denied.

        List<CaptureNotificationText.Reading> readings = new ArrayList<>();
        List<String> packages = new ArrayList<>();
        List<Long> postedAt = new ArrayList<>();
        for (int i = 0; i < alerts.length(); i++) {
            JSONObject alert = alerts.optJSONObject(i);
            String pkg = alert == null ? "" : alert.optString("packageName");
            packages.add(pkg);
            postedAt.add(alert == null ? 0L : alert.optLong("postedAt"));
            readings.add(alert == null ? null : CaptureNotificationText.read(pkg, alert.optString("title"), alert.optString("text")));
        }
        List<List<Integer>> purchases = CaptureNotificationText.purchases(readings, postedAt);
        List<Integer> first = purchases.get(0);
        String[] firstIds = new String[first.size()];
        for (int k = 0; k < first.size(); k++) {
            JSONObject alert = alerts.optJSONObject(first.get(k));
            firstIds[k] = alert == null ? "" : alert.optString("id");
        }
        CaptureNotificationText.Reading firstReading = bestReading(readings, packages, first);
        CaptureNotificationText summary = CaptureNotificationText.describe(firstReading);
        List<CaptureNotificationText.Reading> rest = new ArrayList<>();
        for (int p = 1; p < purchases.size(); p++) rest.add(bestReading(readings, packages, purchases.get(p)));
        CaptureNotificationText more = CaptureNotificationText.more(rest);

        try {
            manager.notify(ID, base(context)
                .setContentTitle(summary.title)
                .setContentText(summary.body)
                .setContentIntent(open(context, ID))
                .addAction(0, "Review", open(context, ID + 100))
                .addAction(0, firstReading != null && firstReading.received() ? "Not money in" : "Not a purchase", action(context, CaptureActionReceiver.DISMISS, ID, firstIds))
                .build());
            if (more == null) manager.cancel(ID_MORE);
            else manager.notify(ID_MORE, base(context)
                .setContentTitle(more.title)
                .setContentText(more.body)
                .setContentIntent(open(context, ID_MORE))
                .setNumber(rest.size())
                .build());
        } catch (SecurityException ignored) {
            // Permission can be revoked between the check and notify; the alerts remain queued.
        }
    }

    /** "Dismissed · McDonald's · SGD 9.45" with Undo, for a short while. */
    static void showDismissed(Context context, CaptureNotificationText.Reading reading, String[] ids) {
        if (!granted(context)) return;
        CaptureNotificationText text = CaptureNotificationText.dismissed(reading);
        try {
            NotificationManagerCompat.from(context).notify(ID_DISMISSED, base(context)
                .setContentTitle(text.title)
                .setContentText(text.body)
                .setTimeoutAfter(UNDO_MS)
                .setAutoCancel(true)
                .addAction(0, "Undo", action(context, CaptureActionReceiver.UNDO, ID_DISMISSED, ids))
                .build());
        } catch (SecurityException ignored) {
            // Nothing to undo from if it cannot be shown; the alerts stay dismissed, as in the app.
        }
    }
}
