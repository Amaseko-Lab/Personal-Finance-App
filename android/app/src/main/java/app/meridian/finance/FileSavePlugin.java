package app.meridian.finance;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Saves a text file (a backup or a CSV) where the person picks, through Android's
 * own "Save to" screen. The WebView ignores web downloads, so src/app/settings/download.ts
 * calls this instead. The file text is never logged.
 */
@CapacitorPlugin(name = "FileSave")
public class FileSavePlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        String filename = call.getString("filename");
        String text = call.getString("text");
        if (filename == null || filename.isEmpty() || text == null) {
            call.reject("Nothing to save.", "INVALID");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("mimeType", "application/json"))
            .putExtra(Intent.EXTRA_TITLE, filename);
        try {
            startActivityForResult(call, intent, "saved");
        } catch (android.content.ActivityNotFoundException ignored) {
            bridge.releaseCall(call);
            call.reject("This phone has no place to save files.", "UNAVAILABLE");
        }
    }

    @ActivityCallback
    private void saved(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        // The bridge keeps a saved call (and the file text) until it is released.
        bridge.releaseCall(call);
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.reject("The file was not saved.", "CANCELLED");
            return;
        }
        String text = call.getString("text", "");
        new Thread(() -> {
            // "wt" truncates, so replacing an older, longer file leaves no stale tail.
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new java.io.IOException("no stream");
                out.write(text.getBytes(StandardCharsets.UTF_8));
                call.resolve();
            } catch (Exception ignored) {
                // Never pass the exception into reject: Capacitor would log it.
                call.reject("The file could not be saved.", "WRITE_FAILED");
            }
        }).start();
    }
}
