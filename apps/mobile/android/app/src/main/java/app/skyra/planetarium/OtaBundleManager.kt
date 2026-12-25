package app.skyra.planetarium

import android.content.Context
import android.content.pm.PackageInfo
import android.os.Build
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.zip.ZipInputStream

object OtaBundleManager {
  private const val PREFS_NAME = "skyra_ota_prefs"
  private const val KEY_ACTIVE_ID = "active_bundle_id"
  private const val KEY_ACTIVE_VERSION = "active_bundle_version"
  private const val KEY_PENDING_ID = "pending_bundle_id"
  private const val KEY_PENDING_ATTEMPTS = "pending_attempts"
  private const val KEY_FOR_VERSION_CODE = "for_native_version_code"

  private const val OTA_ROOT_NAME = "ota"
  private const val MAX_ZIP_ENTRIES = 500
  private const val MAX_EXTRACTED_BYTES = 80L * 1024L * 1024L
  private const val SAFE_ID_REGEX = "^[A-Za-z0-9._-]{1,64}$"

  @Volatile
  private var activeDirCache: File? = null

  private fun prefs(context: Context) =
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  private fun otaRoot(context: Context): File = File(context.filesDir, OTA_ROOT_NAME)

  fun getInstalledPackageInfo(context: Context): Pair<String, Long> {
    val pkg: PackageInfo = context.packageManager.getPackageInfo(context.packageName, 0)
    val versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      pkg.longVersionCode
    } else {
      @Suppress("DEPRECATION")
      pkg.versionCode.toLong()
    }
    return Pair(pkg.versionName ?: "0.0.0", versionCode)
  }

  // Runs before WebView loads to clear stale overlays after native APK updates and roll back failed boots.
  @JvmStatic
  fun prepareOnLaunch(context: Context): File? {
    val (_, installedCode) = getInstalledPackageInfo(context)
    val sp = prefs(context)
    val storedCode = sp.getLong(KEY_FOR_VERSION_CODE, -1L)

    if (storedCode != -1L && storedCode != installedCode) {
      clearAllBundles(context)
      activeDirCache = null
      return null
    }

    val pendingId = sp.getString(KEY_PENDING_ID, null)
    if (!pendingId.isNullOrEmpty()) {
      val attempts = sp.getInt(KEY_PENDING_ATTEMPTS, 0)
      if (attempts >= 1) {
        // Previous launch using this OTA bundle never called confirmReady(); roll back to APK assets.
        deleteDirQuietly(File(otaRoot(context), pendingId))
        sp.edit()
          .remove(KEY_PENDING_ID)
          .remove(KEY_ACTIVE_ID)
          .remove(KEY_ACTIVE_VERSION)
          .putInt(KEY_PENDING_ATTEMPTS, 0)
          .apply()
        activeDirCache = null
        return null
      }
      sp.edit().putInt(KEY_PENDING_ATTEMPTS, attempts + 1).apply()
    }

    val activeId = sp.getString(KEY_ACTIVE_ID, null)
    if (activeId.isNullOrEmpty() || !Regex(SAFE_ID_REGEX).matches(activeId)) {
      activeDirCache = null
      return null
    }
    val dir = File(otaRoot(context), activeId)
    val indexFile = File(dir, "index.html")
    if (!dir.isDirectory || !indexFile.isFile) {
      sp.edit().remove(KEY_ACTIVE_ID).remove(KEY_ACTIVE_VERSION).remove(KEY_PENDING_ID).apply()
      activeDirCache = null
      return null
    }
    activeDirCache = dir
    return dir
  }

  @JvmStatic
  fun getActiveDir(): File? = activeDirCache

  fun getActiveBundleId(context: Context): String? =
    if (activeDirCache != null) prefs(context).getString(KEY_ACTIVE_ID, null) else null

  fun getActiveBundleVersion(context: Context): String? =
    if (activeDirCache != null) prefs(context).getString(KEY_ACTIVE_VERSION, null) else null

  fun confirmReady(context: Context) {
    val sp = prefs(context)
    val activeId = sp.getString(KEY_ACTIVE_ID, null)
    sp.edit().remove(KEY_PENDING_ID).putInt(KEY_PENDING_ATTEMPTS, 0).apply()
    if (!activeId.isNullOrEmpty()) {
      pruneOldBundles(context, activeId)
    }
  }

  fun clearAllBundles(context: Context) {
    deleteDirQuietly(otaRoot(context))
    prefs(context).edit().clear().apply()
    activeDirCache = null
  }

  fun activateBundle(context: Context, bundleId: String, version: String, dir: File, immediate: Boolean) {
    val (_, installedCode) = getInstalledPackageInfo(context)
    prefs(context).edit()
      .putString(KEY_ACTIVE_ID, bundleId)
      .putString(KEY_ACTIVE_VERSION, version)
      .putString(KEY_PENDING_ID, bundleId)
      .putInt(KEY_PENDING_ATTEMPTS, 0)
      .putLong(KEY_FOR_VERSION_CODE, installedCode)
      .apply()
    if (immediate) {
      activeDirCache = dir
    }
  }

  fun activatePendingForReload(context: Context): Boolean {
    val id = prefs(context).getString(KEY_ACTIVE_ID, null) ?: return false
    if (!Regex(SAFE_ID_REGEX).matches(id)) return false
    val dir = File(otaRoot(context), id)
    if (!dir.isDirectory || !File(dir, "index.html").isFile) return false
    activeDirCache = dir
    return true
  }

  fun verifySha256(file: File, expectedHex: String): Boolean {
    val normalized = expectedHex.trim().lowercase()
    if (normalized.length != 64 || !Regex("^[0-9a-f]{64}$").matches(normalized)) return false
    val digest = MessageDigest.getInstance("SHA-256")
    FileInputStream(file).use { input ->
      val buf = ByteArray(16384)
      var read = input.read(buf)
      while (read != -1) {
        digest.update(buf, 0, read)
        read = input.read(buf)
      }
    }
    val actual = digest.digest().joinToString("") { "%02x".format(it) }
    return MessageDigest.isEqual(actual.toByteArray(), normalized.toByteArray())
  }

  fun extractZipSafely(context: Context, zipFile: File, bundleId: String): File {
    require(Regex(SAFE_ID_REGEX).matches(bundleId)) { "Invalid OTA bundle identifier" }
    val targetDir = File(otaRoot(context), bundleId)
    deleteDirQuietly(targetDir)
    if (!targetDir.mkdirs()) error("Could not create OTA directory")

    val canonicalRoot = targetDir.canonicalPath + File.separator
    var entryCount = 0
    var totalBytes = 0L
    val buf = ByteArray(16384)

    ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
      var entry = zis.nextEntry
      while (entry != null) {
        entryCount += 1
        require(entryCount <= MAX_ZIP_ENTRIES) { "OTA archive has too many entries" }
        val outFile = File(targetDir, entry.name)
        val canonicalOut = outFile.canonicalPath
        require(canonicalOut.startsWith(canonicalRoot)) { "Unsafe zip entry path" }
        if (entry.isDirectory) {
          outFile.mkdirs()
        } else {
          outFile.parentFile?.mkdirs()
          FileOutputStream(outFile).use { fos ->
            var read = zis.read(buf)
            while (read != -1) {
              totalBytes += read
              require(totalBytes <= MAX_EXTRACTED_BYTES) { "OTA archive exceeds size limit" }
              fos.write(buf, 0, read)
              read = zis.read(buf)
            }
          }
        }
        zis.closeEntry()
        entry = zis.nextEntry
      }
    }

    require(File(targetDir, "index.html").isFile) { "OTA archive missing index.html" }
    return targetDir
  }

  private fun pruneOldBundles(context: Context, keepId: String) {
    val root = otaRoot(context)
    val children = root.listFiles() ?: return
    for (child in children) {
      if (child.name != keepId) deleteDirQuietly(child)
    }
  }

  private fun deleteDirQuietly(target: File) {
    if (!target.exists()) return
    target.walkBottomUp().forEach { it.delete() }
  }
}
