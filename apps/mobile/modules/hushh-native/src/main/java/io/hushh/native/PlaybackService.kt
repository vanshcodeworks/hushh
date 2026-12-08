package io.hushh.native

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Icon
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder
import android.util.Log
import android.view.KeyEvent

/**
 * PlaybackService — a media playback foreground service that plays a file it is given.
 *
 * WHAT IT DOES
 * ------------
 * Plays one local audio file ([EXTRA_FILE_PATH]) with [MediaPlayer] while a
 * MediaSession-compatible notification is on the `hushh-playback` channel, with play /
 * pause / stop actions. Pausing keeps the file open and the notification; stopping (or the
 * end of the file) releases the player, the session and the notification.
 *
 * WHAT IT DELIBERATELY DOES NOT DO — read this before adding a line
 * -----------------------------------------------------------------
 * It does **not decrypt**. A Drop's ciphertext is an AEAD-encrypted Opus envelope whose key
 * material is wrapped by `HushhNativeModule` (Android Keystore) and derived in
 * `@hushh/crypto`. Neither of those things is reachable from this service, and neither
 * should be: this class has no network, no Keystore access and no crypto dependency. It is
 * handed an already-decrypted file path by the app and plays it. Decryption stays in the
 * JS / `@hushh/crypto` pipeline, and this class never writes a plaintext file of its own —
 * the file it plays is the only plaintext on disk, and its lifetime is owned by whoever
 * produced it (delete it when playback ends).
 *
 * NOT WIRED UP YET (honest status)
 * -------------------------------
 * `withHushhNative.js` declares this service in the manifest, but no code starts it:
 * `HushhNativeModule` exposes no `startPlayback` function and there is no
 * `BroadcastReceiver`. The `hushh://widget/play/:messageId` deep link currently lands on the
 * conversation screen, which decrypts and plays through `expo-audio`. So the service is
 * complete and self-consistent but **unreachable** in this build — see "NOT
 * DEVICE-VERIFIED" in `docs/architecture/ANDROID_NATIVE_ARCHITECTURE.md`.
 *
 * LOCK SCREEN AND HEADSET CONTROLS
 * --------------------------------
 * A [MediaSession] is created, marked active and given a [PlaybackState], and the
 * notification is a `MediaStyle` notification bound to that session's token, so anything
 * that talks to the active session (lock screen controls, Wear, an assistant) drives the
 * same play/pause/stop implementation. Delivering raw `ACTION_MEDIA_BUTTON` broadcasts to
 * this service is not wired (no `setMediaButtonReceiver`, and a receiver would have to be
 * registered in the manifest, which this change does not touch); the callback's
 * `onMediaButtonEvent` exists so a routed event is still handled correctly if a future
 * change wires that up.
 */
class PlaybackService : Service() {

  private var player: MediaPlayer? = null
  private var session: MediaSession? = null

  /** The path handed over by the caller. Kept so a pause/replay does not re-read the intent. */
  private var filePath: String? = null

  /** Optional display title for the notification; never ciphertext. */
  private var displayTitle: String? = null

  override fun onCreate() {
    super.onCreate()
    createChannel()
    createSession()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // Notify first: a service started with `startForegroundService()` must call
    // `startForeground()` on every path, including the ones that stop immediately.
    startForegroundCompat(buildNotification("HUSSH playback", "Starting…", showPlay = true))

    when (intent?.action) {
      ACTION_PAUSE -> {
        pause()
        return START_NOT_STICKY
      }
      ACTION_PLAY -> {
        play()
        return START_NOT_STICKY
      }
      ACTION_STOP -> {
        stopPlayback()
        return START_NOT_STICKY
      }
    }

    val path = intent?.getStringExtra(EXTRA_FILE_PATH)
    if (path.isNullOrBlank() || path.contains("://") || !java.io.File(path).canRead()) {
      // Never start a "playback" service with nothing to play: no track, no service.
      Log.w(TAG, "start ignored: no readable file path was provided")
      stopSelf()
      return START_NOT_STICKY
    }

    prepare(path, intent?.getStringExtra(EXTRA_TITLE))
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    releasePlayer()
    releaseSession()
    stopForegroundCompat()
    super.onDestroy()
  }

  /** Not a bound service; nothing else in this app binds to it. */
  override fun onBind(intent: Intent?): IBinder? = null

  /* -------------------------------------------------------------------- *
   * Playback
   * -------------------------------------------------------------------- */

  /**
   * Load [path] and play it. The path is a plain absolute path produced by the app after it
   * decrypted the envelope; a URI (or a path that cannot be read) is rejected by the
   * caller-side check above rather than being guessed at here.
   */
  private fun prepare(path: String, title: String?) {
    releasePlayer()
    val instance = MediaPlayer()
    try {
      instance.setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build(),
      )
      instance.setDataSource(path)
      // No seek-back and no repeat: a play-once Drop is a single pass, and the session ends
      // with the notification.
      instance.isLooping = false
      instance.setOnPreparedListener { source ->
        source.start()
        setSessionState(PlaybackState.STATE_PLAYING)
        updateNotification(titleText(), "Playing", showPlay = false)
      }
      instance.setOnCompletionListener {
        stopPlayback()
      }
      instance.setOnErrorListener { _, what, extra ->
        Log.w(TAG, "playback error what=$what extra=$extra")
        stopPlayback()
        true
      }
      // Async prepare: I/O never runs on the service's main thread.
      instance.prepareAsync()
      player = instance
      filePath = path
      if (!title.isNullOrBlank()) displayTitle = title
    } catch (error: Exception) {
      Log.w(TAG, "could not load the file for playback", error)
      instance.release()
      stopPlayback()
    }
  }

  private fun play() {
    val instance = player
    if (instance == null) {
      val path = filePath
      if (path != null) {
        prepare(path, displayTitle)
      } else {
        stopSelf()
      }
      return
    }
    instance.start()
    setSessionState(PlaybackState.STATE_PLAYING)
    updateNotification(titleText(), "Playing", showPlay = false)
  }

  private fun pause() {
    val instance = player ?: return
    if (instance.isPlaying) instance.pause()
    setSessionState(PlaybackState.STATE_PAUSED)
    updateNotification(titleText(), "Paused", showPlay = true)
  }

  /** Stop, release everything and remove the notification. */
  private fun stopPlayback() {
    releasePlayer()
    releaseSession()
    stopForegroundCompat()
    stopSelf()
  }

  private fun titleText(): String = if (!displayTitle.isNullOrBlank()) displayTitle!! else "Voice Drop"

  private fun releasePlayer() {
    val instance = player ?: return
    player = null
    filePath = null
    try {
      instance.setOnPreparedListener(null)
      instance.setOnCompletionListener(null)
      instance.setOnErrorListener(null)
      if (instance.isPlaying) instance.stop()
    } catch (error: RuntimeException) {
      Log.w(TAG, "stopping the player threw", error)
    }
    instance.release()
  }

  /* -------------------------------------------------------------------- *
   * MediaSession
   * -------------------------------------------------------------------- */

  private fun createSession() {
    val created = MediaSession(this, SESSION_TAG)
    created.setCallback(object : MediaSession.Callback() {
      override fun onPlay() {
        play()
      }

      override fun onPause() {
        pause()
      }

      override fun onStop() {
        stopPlayback()
      }

      /**
       * Kept so a media-button event that reaches the session still does the right thing.
       * Nothing currently routes those events here (see the class KDoc).
       */
      override fun onMediaButtonEvent(mediaButtonEvent: Intent?): Boolean {
        val key = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          mediaButtonEvent?.getParcelableExtra(Intent.EXTRA_KEY_EVENT, KeyEvent::class.java)
        } else {
          @Suppress("DEPRECATION")
          mediaButtonEvent?.getParcelableExtra<KeyEvent>(Intent.EXTRA_KEY_EVENT)
        }
        if (key == null || key.action != KeyEvent.ACTION_DOWN) {
          return super.onMediaButtonEvent(mediaButtonEvent)
        }
        return when (key.keyCode) {
          KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
            play()
            true
          }
          KeyEvent.KEYCODE_MEDIA_PAUSE -> {
            pause()
            true
          }
          KeyEvent.KEYCODE_MEDIA_STOP -> {
            stopPlayback()
            true
          }
          else -> super.onMediaButtonEvent(mediaButtonEvent)
        }
      }
    })
    created.setActive(true)
    session = created
  }

  private fun setSessionState(state: Int) {
    val session = session ?: return
    val playbackState = PlaybackState.Builder()
      .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_STOP)
      .setState(state, 0L, 1.0f)
      .build()
    session.setPlaybackState(playbackState)
  }

  private fun releaseSession() {
    session?.release()
    session = null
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
      // LOW: an ongoing, silent status notification. Importance is fixed at first creation.
      NotificationManager.IMPORTANCE_LOW,
    ).apply {
      description = "Shown while HUSSH plays a voice Drop."
      setShowBadge(false)
      enableVibration(false)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    manager.createNotificationChannel(channel)
  }

  private fun buildNotification(title: String, text: String, showPlay: Boolean): Notification {
    // Action icons come from the app icon (no drawable resource exists in this module);
    // an explicit Icon avoids the `null`-icon platform-type trap on Notification.Action.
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
      .setCategory(Notification.CATEGORY_TRANSPORT)
      .setVisibility(Notification.VISIBILITY_PUBLIC)

    if (contentIntent != null) builder.setContentIntent(contentIntent)

    val action = if (showPlay) ACTION_PLAY else ACTION_PAUSE
    val label = if (showPlay) "Play" else "Pause"
    val actionIntent = Intent(this, PlaybackService::class.java).setAction(action)
    val actionPending = PendingIntent.getService(
      this,
      REQUEST_TOGGLE,
      actionIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    builder.addAction(Notification.Action.Builder(actionIcon, label, actionPending).build())

    val stopIntent = Intent(this, PlaybackService::class.java).setAction(ACTION_STOP)
    val stopPending = PendingIntent.getService(
      this,
      REQUEST_STOP,
      stopIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    builder.addAction(Notification.Action.Builder(actionIcon, "Stop", stopPending).build())

    // MediaStyle with the live session token: this is what makes the notification
    // MediaSession-compatible rather than three unrelated buttons.
    val style = Notification.MediaStyle()
    session?.let { style.setMediaSession(it.sessionToken) }
    builder.setStyle(style)

    return builder.build()
  }

  private fun updateNotification(title: String, text: String, showPlay: Boolean) {
    val manager = getSystemService(NotificationManager::class.java) ?: return
    manager.notify(NOTIFICATION_ID, buildNotification(title, text, showPlay))
  }

  private fun startForegroundCompat(notification: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      // API 34+ requires the type at start time as well as in the manifest. The constant
      // exists from API 29, which this SDK check covers.
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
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

  private companion object {
    const val TAG = "HushhPlaybackService"

    /** Ids and names must match the table in docs/architecture/ANDROID_NATIVE_ARCHITECTURE.md. */
    const val CHANNEL_ID = "hushh-playback"
    const val CHANNEL_NAME = "Drop playback"
    const val NOTIFICATION_ID = 4711
    const val SESSION_TAG = "HushhPlayback"
    const val REQUEST_TOGGLE = 2
    const val REQUEST_STOP = 3

    const val ACTION_PLAY = "io.hushh.native.action.PLAY"
    const val ACTION_PAUSE = "io.hushh.native.action.PAUSE"
    const val ACTION_STOP = "io.hushh.native.action.STOP_PLAYBACK"

    /** Absolute path to an already-decrypted audio file. Never a URI, never ciphertext. */
    const val EXTRA_FILE_PATH = "io.hushh.native.extra.FILE_PATH"

    /** Optional display title for the notification. */
    const val EXTRA_TITLE = "io.hushh.native.extra.TITLE"
  }
}