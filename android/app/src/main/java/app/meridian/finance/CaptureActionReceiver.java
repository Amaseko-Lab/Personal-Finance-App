package app.meridian.finance;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.app.NotificationManagerCompat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The capture notification's own buttons. Not exported: only Meridian's
 * notifications can reach it. "Not a purchase" takes the purchase's alerts off
 * the queue (as Dismiss does in the app) and keeps them for a short Undo;
 * Undo puts back only what this app kept, never anything from the intent.
 */
public class CaptureActionReceiver extends BroadcastReceiver {
    static final String DISMISS = "app.meridian.finance.CAPTURE_DISMISS";
    static final String UNDO = "app.meridian.finance.CAPTURE_UNDO";
    static final String EXTRA_IDS = "ids";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String[] ids = intent.getStringArrayExtra(EXTRA_IDS);
        if (ids == null || ids.length == 0) return;
        if (DISMISS.equals(intent.getAction())) {
            JSONArray removed = CaptureQueue.dismiss(context, new HashSet<>(Arrays.asList(ids)));
            if (removed.length() == 0) return;
            List<CaptureNotificationText.Reading> readings = new ArrayList<>();
            List<String> packages = new ArrayList<>();
            List<Integer> all = new ArrayList<>();
            for (int i = 0; i < removed.length(); i++) {
                JSONObject alert = removed.optJSONObject(i);
                String pkg = alert == null ? "" : alert.optString("packageName");
                packages.add(pkg);
                readings.add(alert == null ? null : CaptureNotificationText.read(pkg, alert.optString("title"), alert.optString("text")));
                all.add(i);
            }
            CaptureNotifications.showDismissed(context, CaptureNotifications.bestReading(readings, packages, all), ids);
        } else if (UNDO.equals(intent.getAction())) {
            CaptureQueue.undoDismiss(context, new HashSet<>(Arrays.asList(ids)));
            NotificationManagerCompat.from(context).cancel(CaptureNotifications.ID_DISMISSED);
        }
    }
}
