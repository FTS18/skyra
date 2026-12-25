package app.skyra.planetarium

import android.net.Uri
import android.webkit.MimeTypeMap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeWebViewClient
import java.io.File
import java.io.FileInputStream
import java.util.Locale

// Serves updated JS/CSS/HTML from the small OTA overlay directory while falling back to bundled APK data/ assets.
class OtaOverlayWebViewClient(private val bridgeRef: Bridge) : BridgeWebViewClient(bridgeRef) {
  private val localHost: String = Uri.parse(bridgeRef.localUrl).host ?: "localhost"

  override fun shouldInterceptRequest(
    view: WebView,
    request: WebResourceRequest
  ): WebResourceResponse? {
    val activeDir = OtaBundleManager.getActiveDir()
    val url = request.url
    if (activeDir != null && request.method == "GET" && url != null && url.host == localHost) {
      val response = tryServeOverlay(activeDir, url.path ?: "/")
      if (response != null) return response
    }
    return super.shouldInterceptRequest(view, request)
  }

  private fun tryServeOverlay(rootDir: File, rawPath: String): WebResourceResponse? {
    val normalized = rawPath.trimStart('/')
    val candidatePath = when {
      normalized.isEmpty() || !normalized.substringAfterLast('/').contains('.') -> "index.html"
      else -> normalized
    }
    // Never shadow static star catalogs or astrometry packs bundled inside the APK.
    if (candidatePath.startsWith("data/")) return null

    val canonicalRoot = rootDir.canonicalPath + File.separator
    val target = File(rootDir, candidatePath)
    if (!target.canonicalPath.startsWith(canonicalRoot) || !target.isFile) {
      return null
    }
    val mime = resolveMimeType(candidatePath)
    val encoding = if (mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json")) {
      "UTF-8"
    } else {
      null
    }
    return WebResourceResponse(mime, encoding, FileInputStream(target))
  }

  private fun resolveMimeType(path: String): String {
    val ext = path.substringAfterLast('.', "").lowercase(Locale.ROOT)
    return when (ext) {
      "html", "htm" -> "text/html"
      "js", "mjs" -> "application/javascript"
      "css" -> "text/css"
      "json", "webmanifest" -> "application/json"
      "svg" -> "image/svg+xml"
      "wasm" -> "application/wasm"
      "png" -> "image/png"
      "jpg", "jpeg" -> "image/jpeg"
      "webp" -> "image/webp"
      "ico" -> "image/x-icon"
      "woff2" -> "font/woff2"
      "txt" -> "text/plain"
      "xml" -> "application/xml"
      else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    }
  }
}
