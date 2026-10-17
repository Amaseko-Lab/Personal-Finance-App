package app.meridian.finance;

import android.accounts.Account;
import android.app.Activity;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.identity.RevokeAccessRequest;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.util.Arrays;
import java.util.List;

/** Google authorization outside the WebView; no tokens or SDK errors are logged. */
@CapacitorPlugin(name = "GoogleAuthorization")
public class GoogleAuthorizationPlugin extends Plugin {
    // Exactly the scopes in src/sync/google-auth.ts, with no server/offline access.
    private static final String DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
    private static final List<Scope> SCOPES = Arrays.asList(
        new Scope(DRIVE_SCOPE), new Scope("openid"), new Scope("email")
    );
    private ActivityResultLauncher<IntentSenderRequest> consentLauncher;
    private PluginCall pendingCall;
    private PluginCall consentCall;

    @Override
    public void load() {
        consentLauncher = bridge.registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(), this::consentResult
        );
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pendingCall != null || consentCall != null) {
                call.reject("Google sign-in is already in progress.", "BUSY");
                return;
            }
            pendingCall = call;
            // Opt out of scopes granted earlier: src/sync/google-auth.ts rejects a result
            // that carries any scope beyond the three requested here, and Play services
            // adds previously granted ones by default.
            AuthorizationRequest.Builder request = AuthorizationRequest.builder()
                .setRequestedScopes(SCOPES)
                .setOptOutIncludingGrantedScopes(true);
            String email = call.getString("loginHint");
            if (email != null && !email.isEmpty()) request.setAccount(new Account(email, "com.google"));
            if (Boolean.TRUE.equals(call.getBoolean("chooseAccount", false))) {
                request.setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT);
            }
            Identity.getAuthorizationClient(getActivity()).authorize(request.build())
                .addOnSuccessListener(result -> {
                    if (pendingCall != call) return;
                    if (!result.hasResolution()) {
                        finish(call, result);
                    } else if (Boolean.TRUE.equals(call.getBoolean("silent", false))) {
                        reject(call, "Google sign-in needs your permission.", "INTERACTION_REQUIRED");
                    } else if (result.getPendingIntent() == null) {
                        reject(call, "Google sign-in did not finish.", "AUTH_FAILED");
                    } else {
                        try {
                            consentCall = call;
                            consentLauncher.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
                        } catch (RuntimeException ignored) {
                            consentCall = null;
                            reject(call, "Google sign-in did not finish.", "AUTH_FAILED");
                        }
                    }
                })
                .addOnFailureListener(error -> reject(call, "Google sign-in did not finish.", "AUTH_FAILED"));
        });
    }

    private void consentResult(ActivityResult activityResult) {
        PluginCall call = consentCall;
        consentCall = null;
        if (call == null || pendingCall != call) return;
        if (activityResult.getResultCode() != Activity.RESULT_OK || activityResult.getData() == null) {
            reject(call, "Google access was not granted.", "CANCELLED");
            return;
        }
        try {
            finish(call, Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(activityResult.getData()));
        } catch (ApiException error) {
            boolean cancelled = error.getStatusCode() == CommonStatusCodes.CANCELED;
            reject(call, cancelled ? "Google access was not granted." : "Google sign-in did not finish.",
                cancelled ? "CANCELLED" : "AUTH_FAILED");
        }
    }

    private void finish(PluginCall call, AuthorizationResult authorization) {
        String token = authorization.getAccessToken();
        if (token == null || token.isEmpty()) {
            reject(call, "Google did not return a usable sign-in.", "AUTH_FAILED");
            return;
        }
        if (!authorization.getGrantedScopes().contains(DRIVE_SCOPE)) {
            reject(call, "Allow Meridian to use its Google Drive app folder to sync.", "MISSING_SCOPE");
            return;
        }
        // Remove the SDK cache entry, without revoking the grant or this token.
        // The next authorize() fetches a fresh token, even across app restarts;
        // reusing a cached token must not reset our conservative 50-minute TTL.
        Identity.getAuthorizationClient(getActivity())
            .clearToken(ClearTokenRequest.builder().setToken(token).build())
            .addOnSuccessListener(unused -> {
                if (pendingCall != call) return;
                JSObject result = new JSObject();
                result.put("accessToken", token);
                result.put("expiresIn", 3000);
                result.put("scopes", new JSArray(authorization.getGrantedScopes()));
                pendingCall = null;
                call.resolve(result);
            })
            .addOnFailureListener(error -> reject(call, "Google sign-in did not finish.", "AUTH_FAILED"));
    }

    private void reject(PluginCall call, String message, String code) {
        if (pendingCall != call) return;
        pendingCall = null;
        // Never pass the SDK exception into reject: Capacitor would log it.
        call.reject(message, code);
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pendingCall != null) reject(pendingCall, "Google access was not granted.", "CANCELLED");
            String email = call.getString("loginHint");
            if (email == null || email.isEmpty()) {
                disconnected(call, false);
                return;
            }
            RevokeAccessRequest request = RevokeAccessRequest.builder()
                .setAccount(new Account(email, "com.google")).setScopes(SCOPES).build();
            Identity.getAuthorizationClient(getActivity()).revokeAccess(request)
                .addOnSuccessListener(unused -> disconnected(call, true))
                .addOnFailureListener(error -> disconnected(call, false));
        });
    }

    private void disconnected(PluginCall call, boolean revoked) {
        JSObject result = new JSObject();
        result.put("revoked", revoked);
        call.resolve(result);
    }
}
