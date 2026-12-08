package io.hushh.native

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Icon
import android.media.MediaRecorder
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log

/**
 * RecordingService — a microphone foreground service with a visible notification.
 *
 * WHAT IT DOES
 * ------------
 * Records raw microphone audio with [MediaRecorder] into a file path the caller chose
 * ([EXTRA_OUTPUT_PATH]) and keeps a visible, ongoing notification on the `hushh-recording`
 * channel for exactly as long as the microphone is live. Stopping (or cancelling) releases
 * the microphone, stops the recording and removes the notification.
 *
 * WHAT IT DELIBERATELY DOES NOT DO
 * --------------------------------
 * - It does not encrypt, wrap, upload or enqueue anything. Encryption, the outbox row and
 *   delivery are JS concerns (`apps/mobile/src/services/outbox.ts`); the plaintext
 *   recording file belongs to the caller, which must delete it when it is done.
 * - It does not talk to HUSSH APIs, to the Keystore, or to `HushhNativeModule`.
 * - It never starts itself. There is no `BOOT_COMPLETED` receiver, no push handler and no
 *   timer: the only way in is [ACTION_START] / [ACTION_STOP] / [ACTION_CANCEL] sent as the
 *   result of an explicit user action, which in the shipped flow is the
 *   `hushh://widget/record/:contactId` deep link. No silent background recording.
 *
 * NOT WIRED UP YET (honest status)
 * -------------------------------
 * This class is declared in `AndroidManifest.xml` by `apps/mobile/plugins/withHushhNative.js`,
 * but no code starts it: `HushhNativeModule` exposes no `startRecording`/`stopRecording`
 * function and no Intent is sent from JS or from a `BroadcastReceiver`. In this build the
 * conversation screen records with `expo-audio` instead. The class is complete and
 * self-consistent but **unreachable** — see "NOT DEVICE-VERIFIED" in
 * `docs/architecture/ANDROID_NATIVE_ARCHITECTURE.md`. Adding the bridge means a new
 * function in `HushhNativeModule.kt` and a JS call site, neither of which this change may
 * touch.
 *
 * PERMISSIONS
 * -----------
 * `android.permission.RECORD_AUDIO` (runtime-granted) plus `FOREGROUND_SERVICE` /
 * `FOREGROUND_SERVICE_MICROPHONE`, all declared by the config plugin. If `RECORD_AUDIO` has
 * not been granted the service stops itself rather than throwing: the user is told by the
 * notification text, not by a crash.
 */
class RecordingService : Service() {

  /** `null` means the microphone is not held by this service. */
  private var recorder: MediaRecorder? = null

  /** File the current recording is being written to; `null` when nothing is recording. */
  private var outputPath: String? = null

  private var wakeLock: PowerManager.WakeLock? = null

  override fun onCreate() {
    super.onCreate()
    createChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // Always notify before anything else: when the service was started with
    // `startForegroundService()`, Android requires `startForeground()` within a few seconds
    // on every code path, including the ones that immediately stop again.
    startForegroundCompat(buildNotification("HUSSH microphone", "Starting…", false))

    val action = intent?.action
    when (action) {
      ACTION_STOP -> {
        stopRecording(keepFile = true)
        return START_NOT_STICKY
      }
      ACTION_CANCEL -> {
        stopRecording(keepFile = false)
        return START_NOT_STICKY
      }
    }

    val path = intent?.getStringExtra(EXTRA_OUTPUT_PATH)
    if (path.isNullOrBlank() || !isWritableAppPath(path)) {
      // Refuse to touch the microphone without a destination inside this app's own storage.
      Log.w(TAG, "start ignored: no usable output path")
      stopSelf()
      return START_NOT_STICKY
    }

    if (recorder != null) {
      // Duplicate tap: one microphone, one recording. The existing session is left alone.
      Log.w(TAG, "start ignored: already recording")
      return START_NOT_STICKY
    }

    if (!hasMicrophonePermission()) {
      Log.w(TAG, "start ignored: RECORD_AUDIO is not granted")
      updateNotification("HUSSH recorder", "Microphone permission is needed.", false)
      stopSelf()
      return START_NOT_STICKY
    }

    val started = try {
      startRecording(path)
    } catch (error: RuntimeException) {
      // MediaRecorder can throw RuntimeException from prepare()/start() (mic busy, bad state).
      Log.w(TAG, "MediaRecorder start failed", error)
      false
    }
    if (!started) {
      stopRecording(keepFile = false)
      return START_NOT_STICKY
    }

    outputPath = path
    updateNotification("Recording a Drop", "HUSSH is using your microphone.", true)
    // START_NOT_STICKY: a recording killed with the process is never silently restarted.
    // The notification disappears and the app reports the failure instead.
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    stopRecording(keepFile = false)
    super.onDestroy()
  }

  /** Not a bound service; nothing else in this app binds to it. */
  override fun onBind(intent: Intent?): IBinder? = null

  /* -------------------------------------------------------------------- *
   * Recording
   * -------------------------------------------------------------------- */

  private fun startRecording(path: String): Boolean {
    val instance = MediaRecorder()
    return try {
      instance.setAudioSource(MediaRecorder.AudioSource.MIC)
      instance.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
      instance.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
      instance.setOutputFile(path)
      instance.prepare()
      instance.start()
      recorder = instance
      acquireWakeLock()
      true
    } catch (error: Exception) {
      instance.reset()
      instance.release()
      false
    }
  }

  /**
   * Stop and release the microphone and clear the notification. [keepFile] `false` deletes
   * the output file: that is the cancel path, where a half-recorded Drop must not survive on
   * disk. Safe to call when nothing is recording — a Stop action still has to clear the
   * notification a failed start already posted.
   */
  private fun stopRecording(keepFile: Boolean) {
    releaseWakeLock()
    val instance = recorder
    val path = outputPath
    recorder = null
    outputPath = null

    if (instance != null) {
      try {
        instance.stop()
      } catch (error: RuntimeException) {
        // stop() throws when no data was recorded; the file is unusable either way.
        Log.w(TAG, "MediaRecorder stop failed", error)
      }
      instance.reset()
      instance.release()
    }

    if (!keepFile && path != null) {
      try {
        val file = java.io.File(path)
        if (file.exists()) file.delete()
      } catch (error: SecurityException) {
        Log.w(TAG, "could not delete the cancelled recording", error)
      }
    }
    stopForegroundCompat()
    stopSelf()
  }

  /** Keeps the CPU awake so a screen-off recording is not truncated mid-write. */
  private fun acquireWakeLock() {
    if (wakeLock != null) return
    try {
      val power = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
      val lock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, WAKE_LOCK_TAG)
      lock.setReferenceCounted(false)
      lock.acquire(WAKE_LOCK_TIMEOUT_MS)
      wakeLock = lock
    } catch (error: RuntimeException) {
      // A denied wake lock must not stop the recording.
      Log.w(TAG, "wake lock unavailable", error)
    }
  }

  private fun releaseWakeLock() {
    try {
      val lock = wakeLock
      if (lock != null && lock.isHeld) lock.release()
    } catch (error: RuntimeException) {
      Log.w(TAG, "wake lock release failed", error)
    }
    wakeLock = null
  }

  /* -------------------------------------------------------------------- *
   * Notification
   * -------------------------------------------------------------------- */

  private fun createChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java) ?: return
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(
      CHANNEL_ID,
      CHANNEL_NAME,
      // LOW: an ongoing, silent status notification. Importance is fixed when the channel is
      // first created; changing it later does not move an existing channel on any Android
      // version.
      NotificationManager.IMPORTANCE_LOW,
    ).apply {
      description = "Shown while HUSSH is recording from the microphone."
      setShowBadge(false)
      enableVibration(false)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    manager.createNotificationChannel(channel)
  }

  private fun buildNotification(title: String, text: String, stopAction: Boolean): Notification {
    // Action icon comes from the app icon (no drawable resource exists in this module); an
    // explicit Icon avoids the `null`-icon platform-type trap on Notification.Action.
    val actionIcon = Icon.createWithResource(packageName, applicationInfo.icon)

    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val contentIntent = launch?.let {
      PendingIntent.getActivity(
        this,
        0,
        it,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }

    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }

    builder
      // No dedicated monochrome notification icon exists in this module yet, so the app icon
      // is used instead of referencing a drawable that would not compile.
      .setSmallIcon(applicationInfo.icon)
      .setContentTitle(title)
      .setContentText(text)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(Notification.CATEGORY_SERVICE)
      .setVisibility(Notification.VISIBILITY_PUBLIC)

    if (contentIntent != null) builder.setContentIntent(contentIntent)

    if (stopAction) {
      val stopIntent = Intent(this, RecordingService::class.java).setAction(ACTION_STOP)
      val stopPending = PendingIntent.getService(
        this,
        REQUEST_STOP,
        stopIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      builder.addAction(Notification.Action.Builder(actionIcon, STOP_LABEL, stopPending).build())
    }
    return builder.build()
  }

  private fun updateNotification(title: String, text: String, stopAction: Boolean) {
    val manager = getSystemService(NotificationManager::class.java) ?: return
    manager.notify(NOTIFICATION_ID, buildNotification(title, text, stopAction))
  }

  private fun startForegroundCompat(notification: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      // API 34+ requires the type at start time as well as in the manifest. The constants
      // exist from API 29 / 30, which this SDK check covers.
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
  }

  /* -------------------------------------------------------------------- *
   * Guards
   * -------------------------------------------------------------------- */

  private fun hasMicrophonePermission(): Boolean =
    checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) ==
      PackageManager.PERMISSION_GRANTED

  /**
   * The service is not exported, so only this app can start it — but a path still arrives
   * over an Intent. It must be a plain absolute path inside our own cache/files directory:
   * a `content://` or `http://` URI would be handed to MediaRecorder as a URL, and a path
   * outside the sandbox would be a silent write into a shared location.
   */
  private fun isWritableAppPath(path: String): Boolean {
    if (path.contains("://")) return false
    val file = try {
      java.io.File(path).canonicalFile
    } catch (error: RuntimeException) {
      return false
    }
    val roots = listOfNotNull(filesDir.canonicalPath, cacheDir.canonicalPath, externalCacheDir?.canonicalPath)
    return roots.any { root -> file.path == root || file.path.startsWith("$root${java.io.File.separator}") }
  }

  private companion object {
    const val TAG = "HushhRecordingService"

    /** Ids and names must match the table in docs/architecture/ANDROID_NATIVE_ARCHITECTURE.md. */
    const val CHANNEL_ID = "hushh-recording"
    const val CHANNEL_NAME = "Recording"
    const val NOTIFICATION_ID = 4710
    const val WAKE_LOCK_TAG = "hushh:recording"
    const val WAKE_LOCK_TIMEOUT_MS = 60L * 60L * 1000L
    const val REQUEST_STOP = 1
    const val STOP_LABEL = "Stop"

    const val ACTION_START = "io.hushh.native.action.START_RECORDING"
    const val ACTION_STOP = "io.hushh.native.action.STOP_RECORDING"
    const val ACTION_CANCEL = "io.hushh.native.action.CANCEL_RECORDING"

    /** Absolute path inside this app's cache/files directory. Never a URI. */
    const val EXTRA_OUTPUT_PATH = "io.hushh.native.extra.OUTPUT_PATH"
  }
}