package app.meridian.finance;

import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NotificationCapturePlugin.class);
        registerPlugin(GoogleAuthorizationPlugin.class);
        registerPlugin(FileSavePlugin.class);
        super.onCreate(savedInstanceState);
        WebView webView = getBridge().getWebView();
        // Android 12+ stretches the whole WebView at the scroll ends, which drags
        // the fixed header and tab bar with it; the page scrollbar also ran over both bars.
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
    }
}
