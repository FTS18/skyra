package app.skyra.planetarium;

import android.os.Build;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  private volatile boolean hardwareVolumeZoomEnabled = true;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(SkyraSensorPlugin.class);
    super.onCreate(savedInstanceState);

    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    applyImmersiveSystemBars(true);

    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
    if (webView != null) {
      webView.addJavascriptInterface(new SkyraNativeBridge(), "SkyraNative");
    }

    getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
      @Override
      public void handleOnBackPressed() {
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) {
          setEnabled(false);
          getOnBackPressedDispatcher().onBackPressed();
          setEnabled(true);
          return;
        }
        wv.evaluateJavascript("Boolean(window.__skyraOnBack && window.__skyraOnBack())", value -> {
          if (!"true".equals(value)) {
            runOnUiThread(() -> {
              setEnabled(false);
              getOnBackPressedDispatcher().onBackPressed();
              setEnabled(true);
            });
          }
        });
      }
    });
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) {
      applyImmersiveSystemBars(true);
    }
  }

  @Override
  public boolean dispatchKeyEvent(KeyEvent event) {
    int code = event.getKeyCode();
    if (hardwareVolumeZoomEnabled &&
        (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN)) {
      if (event.getAction() == KeyEvent.ACTION_DOWN) {
        final String direction = code == KeyEvent.KEYCODE_VOLUME_UP ? "in" : "out";
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
          webView.post(() -> webView.evaluateJavascript(
              "window.dispatchEvent(new CustomEvent('skyra-hardware-zoom',{detail:{direction:'" + direction + "'}}));",
              null
          ));
        }
      }
      return true;
    }
    return super.dispatchKeyEvent(event);
  }

  private void applyImmersiveSystemBars(boolean enabled) {
    WindowInsetsControllerCompat controller =
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
    if (controller == null) return;
    controller.setSystemBarsBehavior(
        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    );
    if (enabled) {
      controller.hide(WindowInsetsCompat.Type.systemBars());
    } else {
      controller.show(WindowInsetsCompat.Type.systemBars());
    }
  }

  private final class SkyraNativeBridge {
    @JavascriptInterface
    public void setKeepAwake(boolean enabled) {
      runOnUiThread(() -> {
        if (enabled) {
          getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
          getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
      });
    }

    @JavascriptInterface
    public void setImmersive(boolean enabled) {
      runOnUiThread(() -> applyImmersiveSystemBars(enabled));
    }

    @JavascriptInterface
    public void setVolumeZoomEnabled(boolean enabled) {
      hardwareVolumeZoomEnabled = enabled;
    }

    @JavascriptInterface
    public void triggerHaptic(String kind) {
      runOnUiThread(() -> {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        int code = HapticFeedbackConstants.CLOCK_TICK;
        if ("success".equals(kind) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          code = HapticFeedbackConstants.CONFIRM;
        } else if ("medium".equals(kind) || "success".equals(kind)) {
          code = HapticFeedbackConstants.CONTEXT_CLICK;
        }
        webView.performHapticFeedback(code);
      });
    }
  }
}
