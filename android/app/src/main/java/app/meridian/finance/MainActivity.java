package app.meridian.finance;

import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // The page answers "true" when it used the press (an overlay closed, a draft was guarded).
    // Keep in step with src/components/ui/overlayBack.ts.
    private static final String ASK_PAGE_TO_HANDLE_BACK =
        "(function(){try{return typeof window.__meridianHandleBack==='function'&&window.__meridianHandleBack()===true;}"
            + "catch(e){return false;}})()";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NotificationCapturePlugin.class);
        registerPlugin(GoogleAuthorizationPlugin.class);
        registerPlugin(FileSavePlugin.class);
        registerPlugin(AppLockPlugin.class);
        registerPlugin(OwedRemindersPlugin.class);
        super.onCreate(savedInstanceState);
        WebView webView = getBridge().getWebView();
        // Android 12+ stretches the whole WebView at the scroll ends, which drags
        // the fixed header and tab bar with it; the page scrollbar also ran over both bars.
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);

        // The app is dark only: light icons on the status and navigation bars (the bar colours
        // and the window behind them are set in the theme).
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);

        installBackHandling(webView);
    }

    /**
     * One Back priority (the keyboard's own dismissal comes first, before the activity sees
     * Back): the page closes its topmost sheet or dialog or guards a draft; otherwise the
     * WebView goes back in route history; otherwise the app exits. Capacitor 8 has no Back
     * handling of its own without the App plugin, so without this Back always exited.
     */
    private void installBackHandling(WebView webView) {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                webView.evaluateJavascript(ASK_PAGE_TO_HANDLE_BACK, handled -> {
                    if ("true".equals(handled)) return;
                    if (webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        // Hand the press to the next callback: the system default, which leaves the app.
                        setEnabled(false);
                        getOnBackPressedDispatcher().onBackPressed();
                        setEnabled(true);
                    }
                });
            }
        });
    }
}
