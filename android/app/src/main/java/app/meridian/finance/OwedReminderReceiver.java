package app.meridian.finance;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * A money owed reminder's alarm, and the moments Android drops every alarm:
 * a restart and an app update. Only the system and Meridian's own alarms reach it.
 */
public class OwedReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (OwedReminders.FIRE.equals(action)) {
            String id = intent.getStringExtra(OwedReminders.EXTRA_ID);
            if (id != null) OwedReminders.fire(context, id);
        } else if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            OwedReminders.restore(context);
        }
    }
}
