package app.skyra.planetarium;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.util.Base64;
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
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
  private static final int MAX_SHARED_IMAGE_BYTES = 15 * 1024 * 1024;
  private volatile boolean hardwareVolumeZoomEnabled = true;
  private volatile String pendingSharedImageJson = "";

  @Override
  public void onCreate(Bundle savedInstanceState) {
    File otaDir = OtaBundleManager.prepareOnLaunch(getApplicationContext());
    registerPlugin(SkyraSensorPlugin.class);
    registerPlugin(SkyraUpdaterPlugin.class);
    super.onCreate(savedInstanceState);

    if (getBridge() != null) {
      getBridge().setWebViewClient(new OtaOverlayWebViewClient(getBridge()));
      if (otaDir != null) {
        getBridge().reload();
      }
    }

    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    applyImmersiveSystemBars(true);

    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
    if (webView != null) {
      webView.setHapticFeedbackEnabled(true);
      webView.addJavascriptInterface(new SkyraNativeBridge(), "SkyraNative");
    }

    EphemerisSyncWorker.schedulePeriodic(getApplicationContext());
    handleIncomingShareIntent(getIntent());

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
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    handleIncomingShareIntent(intent);
  }

  private void handleIncomingShareIntent(Intent intent) {
    if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
    Uri streamUri =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
            : resolveLegacyStreamUri(intent);
    if (streamUri == null) return;
    String mimeType = getContentResolver().getType(streamUri);
    if (mimeType == null || !mimeType.startsWith("image/")) {
      mimeType = "image/jpeg";
    }
    final String finalMime = mimeType;
    new Thread(() -> {
      try (InputStream in = getContentResolver().openInputStream(streamUri)) {
        if (in == null) return;
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] chunk = new byte[16384];
        int total = 0;
        int read;
        while ((read = in.read(chunk)) != -1) {
          total += read;
          if (total > MAX_SHARED_IMAGE_BYTES) return;
          buf.write(chunk, 0, read);
        }
        JSONObject payload = new JSONObject();
        payload.put("mimeType", finalMime);
        payload.put("name", "shared-sky.jpg");
        payload.put("base64", Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP));
        pendingSharedImageJson = payload.toString();
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
          webView.post(() -> webView.evaluateJavascript(
              "window.dispatchEvent(new Event('skyra-shared-image'));",
              null
          ));
        }
      } catch (Exception ignored) {
        // Ignore unreadable or oversized share URIs.
      }
    }).start();
  }

  @SuppressWarnings("deprecation")
  private Uri resolveLegacyStreamUri(Intent intent) {
    return intent.getParcelableExtra(Intent.EXTRA_STREAM);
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

    @JavascriptInterface
    public String consumePendingSharedImage() {
      String out = pendingSharedImageJson;
      pendingSharedImageJson = "";
      return out != null ? out : "";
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
