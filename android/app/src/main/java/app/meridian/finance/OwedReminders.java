package app.meridian.finance;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Money owed reminders (see src/app/owed/reminders.ts).
 *
 * The web layer hands over the full list of reminders still to come; this
 * replaces whatever was scheduled, keeps the list in app-private storage and
 * sets one system alarm per reminder, so each fires with Meridian closed. The
 * list is scheduled again after a restart or an app update (alarms do not
 * survive either); one whose time passed while the phone was off is shown
 * then. No push service and no network: everything stays on the phone.
 *
 * Alarms are inexact (setAndAllowWhileIdle): Android may hold one back a few
 * minutes to save battery, which suits a reminder and needs no extra permission.
 */
final class OwedReminders {
    static final String CHANNEL = "meridian_money_owed";
    static final String OPEN_OWED = "app.meridian.finance.OPEN_MONEY_OWED";
    static final String FIRE = "app.meridian.finance.OWED_REMINDER";
    static final String EXTRA_ID = "id";
    private static final String PREFS = "meridian_owed_reminders";
    private static final String KEY = "reminders";

    private OwedReminders() {}

    /** One reminder: what the web layer sent. */
    static final class Entry {
        final String id;
        final long at;
        final String title;
        final String body;

        Entry(String id, long at, String title, String body) {
            this.id = id;
            this.at = at;
            this.title = title;
            this.body = body;
        }
    }

    /** A notification id per item that stays clear of the capture notifications (62 to 164). */
    static int notificationId(String id) {
        return 1_000 + (id.hashCode() & 0x3FFF_FFFF);
    }

    /** Whether a reminder's time has come (or passed while the phone was off). */
    static boolean due(long at, long now) {
        return at <= now;
    }

    /** Well-formed entries only; a bad one is skipped, never fatal. */
    static List<Entry> parse(JSONArray raw) {
        List<Entry> entries = new ArrayList<>();
        if (raw == null) return entries;
        for (int i = 0; i < raw.length(); i++) {
            JSONObject o = raw.optJSONObject(i);
            if (o == null) continue;
            String id = o.optString(EXTRA_ID, "");
            long at = o.optLong("at", 0L);
            String title = o.optString("title", "");
            if (id.isEmpty() || at <= 0L || title.isEmpty()) continue;
            entries.add(new Entry(id, at, title, o.optString("body", "")));
        }
        return entries;
    }

    private static JSONArray toJson(List<Entry> entries) {
        JSONArray out = new JSONArray();
        for (Entry e : entries) {
            try {
                out.put(new JSONObject().put(EXTRA_ID, e.id).put("at", e.at).put("title", e.title).put("body", e.body));
            } catch (JSONException ignored) {
                // Only strings and numbers go in; nothing to recover.
            }
        }
        return out;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static List<Entry> stored(Context context) {
        try {
            return parse(new JSONArray(prefs(context).getString(KEY, "[]")));
        } catch (JSONException e) {
            return new ArrayList<>();
        }
    }

    private static void store(Context context, List<Entry> entries) {
        prefs(context).edit().putString(KEY, toJson(entries).toString()).apply();
    }

    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Money owed reminders", NotificationManager.IMPORTANCE_DEFAULT);
            context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    /** Whether a reminder can be shown: Android's permission, the app's switch and this channel's own. */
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

    private static PendingIntent alarm(Context context, String id, int flags) {
        Intent intent = new Intent(context, OwedReminderReceiver.class)
            .setAction(FIRE)
            // The data makes each item's alarm its own, so cancelling one never cancels another.
            .setData(Uri.fromParts("meridian-owed", id, null))
            .putExtra(EXTRA_ID, id);
        return PendingIntent.getBroadcast(context, notificationId(id), intent, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void cancelAlarm(Context context, String id) {
        PendingIntent pending = alarm(context, id, PendingIntent.FLAG_NO_CREATE);
        if (pending == null) return;
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms != null) alarms.cancel(pending);
        pending.cancel();
    }

    private static void setAlarm(Context context, Entry entry) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms == null) return;
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, entry.at, alarm(context, entry.id, PendingIntent.FLAG_UPDATE_CURRENT));
    }

    /** Replace everything scheduled with `incoming` (the web layer's full list). */
    static synchronized void replace(Context context, JSONArray incoming) {
        List<Entry> next = parse(incoming);
        List<String> keep = new ArrayList<>();
        for (Entry e : next) keep.add(e.id);
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        for (Entry old : stored(context)) {
            cancelAlarm(context, old.id);
            // A reminder already showing for an item that was settled or deleted goes away too.
            if (!keep.contains(old.id)) manager.cancel(notificationId(old.id));
        }
        long now = System.currentTimeMillis();
        List<Entry> future = new ArrayList<>();
        for (Entry e : next) {
            if (due(e.at, now)) continue; // The web layer only sends future ones; a stale clock skips the rest.
            future.add(e);
            setAlarm(context, e);
        }
        store(context, future);
    }

    /** After a restart or an update: show what was missed, set alarms for the rest. */
    static synchronized void restore(Context context) {
        long now = System.currentTimeMillis();
        List<Entry> future = new ArrayList<>();
        for (Entry e : stored(context)) {
            if (due(e.at, now)) show(context, e);
            else {
                future.add(e);
                setAlarm(context, e);
            }
        }
        store(context, future);
    }

    /** An alarm went off: show that reminder and forget it. */
    static synchronized void fire(Context context, String id) {
        List<Entry> rest = new ArrayList<>();
        for (Entry e : stored(context)) {
            if (e.id.equals(id)) show(context, e);
            else rest.add(e);
        }
        store(context, rest);
    }

    private static void show(Context context, Entry entry) {
        createChannel(context);
        if (!granted(context)) return;
        int nid = notificationId(entry.id);
        Intent open = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(OPEN_OWED, true);
        PendingIntent tap = PendingIntent.getActivity(context, nid, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            NotificationManagerCompat.from(context).notify(nid, new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_capture_notification)
                .setColor(ContextCompat.getColor(context, R.color.meridian_indigo))
                .setContentTitle(entry.title)
                .setContentText(entry.body)
                .setContentIntent(tap)
                .setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .build());
        } catch (SecurityException ignored) {
            // Permission can be revoked between the check and notify; the item stays in Money owed.
        }
    }
}
