package __PACKAGE__;

import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import java.util.Locale;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    // v7.061 - the Back button of the phone. Capacitor without the @capacitor/app plugin has NO back handling of its own:
    // the system default closed the application at the first press, wherever the user was. Now:
    //   * the page (window.__ccBackState, Layout.jsx) says what Back means right now: "back" = go back in the menu
    //     (the page's own history follows the menu hierarchy, see HierarchicalBack.jsx), "handled" = the page has just closed
    //     its open menu, "exit" = the user is on the Табло (the start page);
    //   * on the start page the first press only shows "press once more to exit", the second one within 2 s closes the app;
    //   * a page that does not answer (the sign-in pages, an old page) = go back while the history has something, otherwise the same two presses.
    private static final long EXIT_WINDOW_MS = 2000;
    private static final String ASK_PAGE =
        "(function(){try{return window.__ccBackState?window.__ccBackState():null;}catch(e){return null;}})()";

    private long lastExitPressAt = 0;
    private Toast exitToast;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CatchCountAlarmPlugin.class); // before super.onCreate, as Capacitor requires for plugins of the app itself
        super.onCreate(savedInstanceState);
        // added after the ones of Capacitor, so it is asked first
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                onBackKey();
            }
        });
    }

    private void onBackKey() {
        final WebView wv = getBridge() == null ? null : getBridge().getWebView();
        if (wv == null) {
            finish();
            return;
        }
        wv.evaluateJavascript(ASK_PAGE, value -> onPageAnswer(wv, value));
    }

    private void onPageAnswer(WebView wv, String value) {
        String action = "";
        String msg = "";
        try {
            if (value != null && value.startsWith("{")) {
                JSONObject o = new JSONObject(value);
                action = o.optString("action", "");
                msg = o.optString("msg", "");
            }
        } catch (Exception ignored) {
            // an answer that is not understood = no answer
        }
        if ("handled".equals(action)) {
            lastExitPressAt = 0;
            return;
        }
        if (!"exit".equals(action) && wv.canGoBack()) {
            lastExitPressAt = 0;
            wv.goBack();
            return;
        }
        // the start page (or nowhere to go back to): two presses leave the application
        long now = SystemClock.elapsedRealtime();
        if (lastExitPressAt != 0 && now - lastExitPressAt <= EXIT_WINDOW_MS) {
            lastExitPressAt = 0;
            if (exitToast != null) exitToast.cancel();
            finish();
            return;
        }
        lastExitPressAt = now;
        if (msg == null || msg.isEmpty()) {
            msg = "bg".equals(Locale.getDefault().getLanguage()) ? "Натисни още веднъж за изход" : "Press back again to exit";
        }
        if (exitToast != null) exitToast.cancel();
        exitToast = Toast.makeText(this, msg, Toast.LENGTH_SHORT);
        exitToast.show();
    }
}
