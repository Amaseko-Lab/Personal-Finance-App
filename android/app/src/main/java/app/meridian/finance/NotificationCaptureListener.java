package app.meridian.finance;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Receives every notification Android shows once the person grants
 * notification access, and keeps only payment-like alerts from allowlisted apps.
 * Everything else is dropped on the spot: never stored, never logged.
 *
 * The allowlist rule matches sourceForPackage() in src/capture/alerts.ts.
 * The amount rule matches hasCurrencyAmount() in src/capture/alerts.ts.
 */
public class NotificationCaptureListener extends NotificationListenerService {
    static final String WALLET_PACKAGE = "com.google.android.apps.walletnfcrel";
    // Keep this exact list in sync with sourceForPackage() in src/capture/alerts.ts.
    private static final Set<String> DBS_PACKAGES = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
        "com.dbs.sg.dbsmbanking",
        "com.dbs.sg.posbmbanking"
    )));
    // Keep in sync with MARI_PACKAGE in src/capture/alerts.ts (a test compares them).
    static final String MARI_PACKAGE = "sg.com.maribankmobile.digitalbank";

    static boolean isAllowed(String packageName) {
        return WALLET_PACKAGE.equals(packageName) || DBS_PACKAGES.contains(packageName) || MARI_PACKAGE.equals(packageName);
    }

    @Override
    public void onListenerConnected() {
        CaptureQueue.markConnected(this);
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || !isAllowed(sbn.getPackageName())) return;
        Notification notification = sbn.getNotification();
        if (notification == null) return;
        // Group summaries repeat their children; ongoing ones are progress, not alerts.
        if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        if ((notification.flags & Notification.FLAG_ONGOING_EVENT) != 0) return;

        Bundle extras = notification.extras;
        if (extras == null) return;
        String title = text(extras.getCharSequence(Notification.EXTRA_TITLE));
        // The expanded text is the full alert; the short text is often cut off.
        String text = text(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        if (text.isEmpty()) text = text(extras.getCharSequence(Notification.EXTRA_TEXT));
        if (text.isEmpty() && title.isEmpty()) return;
        if (!CurrencyAmountFilter.hasCurrencyAmount(title, text)) return;

        long postedAt = sbn.getPostTime();
        try {
            JSONObject alert = new JSONObject();
            // Same notification re-posted with the same text keeps the same id.
            alert.put("id", sbn.getPackageName() + ":" + postedAt + ":" + Integer.toHexString((title + "\n" + text).hashCode()));
            alert.put("packageName", sbn.getPackageName());
            alert.put("title", title);
            alert.put("text", text);
            alert.put("postedAt", postedAt);
            CaptureQueue.add(this, alert);
        } catch (JSONException ignored) {
            // A value JSON cannot hold: drop the alert rather than store part of it.
        }
    }

    private static String text(CharSequence value) {
        return value == null ? "" : value.toString().trim();
    }
}
