package app.meridian.finance;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import androidx.activity.result.ActivityResult;
import androidx.annotation.RequiresApi;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * App lock in the Android app (src/app/security/app-lock.ts). The WebView has no passkeys, so the
 * page asks this plugin instead. It shows Android's own prompt: fingerprint or face where the phone
 * has them, with the phone's PIN, pattern or password as the fallback. Meridian only learns whether
 * the owner confirmed. It uses Android's built-in APIs, so the app needs no extra library.
 *
 *  - Android 10 and newer: the system BiometricPrompt, which offers the screen lock as well.
 *  - Android 7 to 9: the system "confirm your screen lock" screen.
 */
@CapacitorPlugin(name = "AppLock")
public class AppLockPlugin extends Plugin {
    private static final String TITLE = "Unlock Meridian";
    private static final String SUBTITLE = "Use your fingerprint, face or phone PIN";

    /** True when the phone has a screen lock, so Meridian can ask the owner to confirm. */
    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", hasScreenLock());
        call.resolve(result);
    }

    @PluginMethod
    public void verify(PluginCall call) {
        if (!hasScreenLock()) {
            call.reject("This phone has no screen lock.", "UNAVAILABLE");
            return;
        }
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Meridian is not open.", "UNAVAILABLE");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            activity.runOnUiThread(() -> showBiometricPrompt(call, activity));
        } else {
            confirmScreenLock(call);
        }
    }

    private boolean hasScreenLock() {
        KeyguardManager keyguard = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        return keyguard != null && keyguard.isDeviceSecure();
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    @SuppressWarnings("deprecation")
    private void showBiometricPrompt(PluginCall call, Activity activity) {
        BiometricPrompt.Builder builder = new BiometricPrompt.Builder(activity).setTitle(TITLE).setSubtitle(SUBTITLE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            builder.setAllowedAuthenticators(
                BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
        } else {
            builder.setDeviceCredentialAllowed(true);
        }
        BiometricPrompt prompt = builder.build();
        prompt.authenticate(new CancellationSignal(), activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                call.resolve();
            }

            @Override
            public void onAuthenticationError(int errorCode, CharSequence errString) {
                // Cancelled, too many tries or no screen lock. A single failed finger is not an
                // error: the prompt stays up for another try.
                call.reject("Your phone didn't confirm it's you.", "CANCELLED");
            }
        });
    }

    @SuppressWarnings("deprecation")
    private void confirmScreenLock(PluginCall call) {
        KeyguardManager keyguard = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        Intent intent = keyguard == null ? null : keyguard.createConfirmDeviceCredentialIntent(TITLE, SUBTITLE);
        if (intent == null) {
            call.reject("This phone has no screen lock.", "UNAVAILABLE");
            return;
        }
        startActivityForResult(call, intent, "confirmed");
    }

    @ActivityCallback
    private void confirmed(PluginCall call, ActivityResult result) {
        if (call == null) return;
        bridge.releaseCall(call);
        if (result.getResultCode() == Activity.RESULT_OK) call.resolve();
        else call.reject("Your phone didn't confirm it's you.", "CANCELLED");
    }
}
