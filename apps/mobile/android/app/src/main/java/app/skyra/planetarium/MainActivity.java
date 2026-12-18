package app.skyra.planetarium;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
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
      webView.setHapticFeedbackEnabled(true);
      webView.addJavascriptInterface(new SkyraNativeBridge(), "SkyraNative");
    }

    EphemerisSyncWorker.schedulePeriodic(getApplicationContext());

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
        try {
          Vibrator vibrator = null;
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm =
                (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            if (vm != null) {
              vibrator = vm.getDefaultVibrator();
            }
          } else {
            vibrator = resolveLegacyVibrator();
          }

          if (vibrator != null && vibrator.hasVibrator()) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
              if ("success".equals(kind)) {
                vibrator.vibrate(
                    VibrationEffect.createWaveform(new long[] {0, 18, 42, 24}, -1));
              } else {
                int effect = "medium".equals(kind)
                    ? VibrationEffect.EFFECT_CLICK
                    : VibrationEffect.EFFECT_TICK;
                vibrator.vibrate(VibrationEffect.createPredefined(effect));
              }
              return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
              long ms = "medium".equals(kind) || "success".equals(kind) ? 30L : 20L;
              int amp = "medium".equals(kind) || "success".equals(kind) ? 165 : 100;
              vibrator.vibrate(VibrationEffect.createOneShot(ms, amp));
              return;
            }
            vibrateLegacy(vibrator, "medium".equals(kind) || "success".equals(kind) ? 30L : 20L);
            return;
          }
        } catch (Exception ignored) {
          // Fall back to view haptic feedback if hardware Vibrator lookup fails.
        }

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        int code = HapticFeedbackConstants.KEYBOARD_TAP;
        if ("success".equals(kind) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          code = HapticFeedbackConstants.CONFIRM;
        } else if ("medium".equals(kind) || "success".equals(kind)) {
          code = HapticFeedbackConstants.CONTEXT_CLICK;
        }
        webView.performHapticFeedback(code, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
      });
    }

    @JavascriptInterface
    public String getCachedEphemeris(String kind) {
      if (!"tle".equals(kind) && !"comets".equals(kind)) return "";
      SharedPreferences prefs =
          getApplicationContext().getSharedPreferences(EphemerisSyncWorker.PREFS_NAME, Context.MODE_PRIVATE);
      return prefs.getString(kind, "");
    }

    @JavascriptInterface
    public void saveCachedEphemeris(String kind, String json) {
      if ((!"tle".equals(kind) && !"comets".equals(kind)) || json == null || json.isEmpty()) return;
      SharedPreferences prefs =
          getApplicationContext().getSharedPreferences(EphemerisSyncWorker.PREFS_NAME, Context.MODE_PRIVATE);
      prefs.edit().putString(kind, json).apply();
    }

    @SuppressWarnings("deprecation")
    private Vibrator resolveLegacyVibrator() {
      return (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
    }

    @SuppressWarnings("deprecation")
    private void vibrateLegacy(Vibrator vibrator, long ms) {
      vibrator.vibrate(ms);
    }
  }
}
