package app.meridian.finance;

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
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONException;
import java.util.HashSet;
import java.util.Set;

/** The web layer's view of the capture queue (see src/capture/native.ts). */
@CapacitorPlugin(name = "NotificationCapture")
public class NotificationCapturePlugin extends Plugin {

    private boolean accessGranted() {
        return NotificationManagerCompat.getEnabledListenerPackages(getContext()).contains(getContext().getPackageName());
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("accessGranted", accessGranted());
        result.put("queued", CaptureQueue.list(getContext()).length());
        result.put("lastCaptureAt", CaptureQueue.lastCaptureAt(getContext()));
        result.put("listenerConnectedAt", CaptureQueue.listenerConnectedAt(getContext()));
        call.resolve(result);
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
