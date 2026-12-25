package app.skyra.planetarium

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

@CapacitorPlugin(name = "SkyraUpdater")
class SkyraUpdaterPlugin : Plugin() {
  private val executor = Executors.newSingleThreadExecutor()

  private val allowedHosts = setOf(
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "raw.githubusercontent.com"
  )

  @PluginMethod
  fun getInstalledInfo(call: PluginCall) {
    val (versionName, versionCode) = OtaBundleManager.getInstalledPackageInfo(context)
    val out = JSObject().apply {
      put("versionName", versionName)
      put("versionCode", versionCode)
      put("activeOtaBundleId", OtaBundleManager.getActiveBundleId(context))
      put("activeOtaVersion", OtaBundleManager.getActiveBundleVersion(context))
      put("isNative", true)
    }
    call.resolve(out)
  }

  @PluginMethod
  fun confirmOtaReady(call: PluginCall) {
    OtaBundleManager.confirmReady(context)
    call.resolve()
  }

  @PluginMethod
  fun resetOta(call: PluginCall) {
    OtaBundleManager.clearAllBundles(context)
    bridge.reload()
    call.resolve()
  }

  @PluginMethod
  fun reloadPendingOta(call: PluginCall) {
    val activated = OtaBundleManager.activatePendingForReload(context)
    if (!activated) {
      call.reject("No staged OTA bundle found.")
      return
    }
    bridge.reload()
    call.resolve()
  }

  @PluginMethod
  fun downloadAndInstallApk(call: PluginCall) {
    val url = call.getString("url")?.trim().orEmpty()
    val sha256 = call.getString("sha256")?.trim().orEmpty()
    if (!isAllowedHttpsUrl(url)) {
      call.reject("Unsupported update download URL.")
      return
    }
    if (sha256.length != 64) {
      call.reject("Missing APK checksum verification hash.")
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
      val settingsIntent = Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:${context.packageName}")
      ).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(settingsIntent)
      call.resolve(JSObject().put("status", "needs_permission"))
      return
    }

    executor.execute {
      val target = File(File(context.cacheDir, "updates"), "skyra-update.apk")
      try {
        downloadFile(url, target, "apk")
        if (!OtaBundleManager.verifySha256(target, sha256)) {
          target.delete()
          call.reject("APK checksum mismatch — download aborted.")
          return@execute
        }
        val apkUri = FileProvider.getUriForFile(
          context,
          "${context.packageName}.fileprovider",
          target
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(apkUri, "application/vnd.android.package-archive")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(installIntent)
        call.resolve(JSObject().put("status", "installer_opened"))
      } catch (err: Exception) {
        target.delete()
        call.reject(err.message ?: "APK update failed.")
      }
    }
  }

  @PluginMethod
  fun downloadAndApplyOta(call: PluginCall) {
    val url = call.getString("url")?.trim().orEmpty()
    val sha256 = call.getString("sha256")?.trim().orEmpty()
    val bundleId = call.getString("bundleId")?.trim().orEmpty()
    val version = call.getString("version")?.trim().orEmpty()
    val minNative = call.getInt("minNativeVersionCode", 0) ?: 0
    val reloadNow = call.getBoolean("reloadNow", false) ?: false

    val (_, installedCode) = OtaBundleManager.getInstalledPackageInfo(context)
    if (minNative > installedCode) {
      call.reject("A native APK update is required before applying this web bundle.")
      return
    }
    if (!isAllowedHttpsUrl(url) || sha256.length != 64 || bundleId.isEmpty()) {
      call.reject("Invalid OTA update metadata.")
      return
    }

    executor.execute {
      val zipFile = File(File(context.cacheDir, "updates"), "skyra-web-ota.zip")
      try {
        downloadFile(url, zipFile, "ota")
        if (!OtaBundleManager.verifySha256(zipFile, sha256)) {
          zipFile.delete()
          call.reject("Web bundle checksum mismatch — update aborted.")
          return@execute
        }
        val dir = OtaBundleManager.extractZipSafely(context, zipFile, bundleId)
        zipFile.delete()
        OtaBundleManager.activateBundle(
          context,
          bundleId,
          version.ifEmpty { bundleId },
          dir,
          immediate = reloadNow
        )
        if (reloadNow) {
          bridge.reload()
        }
        call.resolve(JSObject().put("status", if (reloadNow) "reloading" else "staged"))
      } catch (err: Exception) {
        zipFile.delete()
        call.reject(err.message ?: "OTA update failed.")
      }
    }
  }

  private fun isAllowedHttpsUrl(raw: String): Boolean {
    val uri = Uri.parse(raw)
    if (!"https".equals(uri.scheme, ignoreCase = true)) return false
    val host = uri.host?.lowercase() ?: return false
    if (host !in allowedHosts) return false
    if (host == "github.com" || host == "raw.githubusercontent.com") {
      return uri.path?.startsWith("/FTS18/skyra/") == true
    }
    return true
  }

  private fun downloadFile(initialUrl: String, target: File, track: String) {
    target.parentFile?.mkdirs()
    var currentUrl = initialUrl
    var conn: HttpURLConnection? = null
    try {
      for (hop in 0..5) {
        require(isAllowedHttpsUrl(currentUrl)) { "Blocked redirect to untrusted host" }
        val nextConn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
          instanceFollowRedirects = false
          connectTimeout = 15_000
          readTimeout = 30_000
          setRequestProperty("User-Agent", "SkyraAndroidUpdater")
        }
        val code = nextConn.responseCode
        if (code in 301..308) {
          val location = nextConn.getHeaderField("Location") ?: error("Missing redirect Location")
          nextConn.disconnect()
          currentUrl = URL(URL(currentUrl), location).toString()
          continue
        }
        require(code in 200..299) { "HTTP $code while downloading update" }
        conn = nextConn
        break
      }
      val activeConn = conn ?: error("Too many redirects while downloading update")
      val total = activeConn.contentLengthLong
      var received = 0L
      var lastEmitMs = 0L

      activeConn.inputStream.use { input ->
        FileOutputStream(target).use { output ->
          val buf = ByteArray(16384)
          var read = input.read(buf)
          while (read != -1) {
            output.write(buf, 0, read)
            received += read
            val now = System.currentTimeMillis()
            if (now - lastEmitMs >= 120L || (total > 0 && received >= total)) {
              lastEmitMs = now
              val pct = if (total > 0) ((received * 100L) / total).toInt().coerceIn(0, 100) else -1
              notifyListeners(
                "downloadProgress",
                JSObject().apply {
                  put("track", track)
                  put("receivedBytes", received)
                  put("totalBytes", total)
                  put("percent", pct)
                }
              )
            }
            read = input.read(buf)
          }
        }
      }
    } finally {
      conn?.disconnect()
    }
  }

  override fun handleOnDestroy() {
    executor.shutdownNow()
    super.handleOnDestroy()
  }
}
