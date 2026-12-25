package expo.modules.sessionnotification

import android.content.Context
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log

/**
 * The vibration and the sound of a rest's end. They are played by hand rather than by the notification channel: the app's own
 * settings turn them on and off, and a vibration with alarm usage gets through from the background and with the ringer silent.
 */
internal class RestAlert(private val context: Context) {
  private val vibrator: Vibrator =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      context.getSystemService(VibratorManager::class.java).defaultVibrator
    } else {
      @Suppress("DEPRECATION")
      context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
    }

  private var ringtone: Ringtone? = null
  private var vibratesUntil = 0L

  fun restOver(settings: AlertSettings) {
    stop()
    if (!settings.vibrate && !settings.sound) return
    stayAwake()
    if (settings.vibrate) vibrate(END_TIMINGS, END_AMPLITUDES)
    if (settings.sound) play()
  }

  fun warning() {
    stayAwake()
    vibrate(WARNING_TIMINGS, WARNING_AMPLITUDES)
  }

  /** Stops only what this class started: cancelling any time would also cut the app's haptics. */
  fun stop() {
    if (SystemClock.elapsedRealtime() < vibratesUntil) quietly { vibrator.cancel() }
    vibratesUntil = 0
    ringtone?.let { quietly { it.stop() } }
    ringtone = null
  }

  /** The alarm keeps the phone awake only until its receiver returns. */
  private fun stayAwake() = quietly {
    context.getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TrainingTracker:rest-alert")
      .acquire(AWAKE_MS)
  }

  private fun vibrate(timings: LongArray, amplitudes: IntArray) = quietly {
    if (!vibrator.hasVibrator()) return@quietly
    vibratesUntil = SystemClock.elapsedRealtime() + timings.sum()
    val alarm = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      @Suppress("DEPRECATION")
      vibrator.vibrate(timings, -1, alarm)
      return@quietly
    }
    val effect =
      if (vibrator.hasAmplitudeControl()) VibrationEffect.createWaveform(timings, amplitudes, -1)
      else VibrationEffect.createWaveform(timings, -1)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM))
    } else {
      @Suppress("DEPRECATION")
      vibrator.vibrate(effect, alarm)
    }
  }

  private fun play() = quietly {
    val sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION) ?: return@quietly
    ringtone = RingtoneManager.getRingtone(context, sound)?.apply {
      audioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isLooping = false
      play()
    }
  }

  /** A phone that cannot vibrate or play must not cost the user the notification. */
  private fun quietly(action: () -> Unit) {
    try {
      action()
    } catch (error: RuntimeException) {
      Log.w("SessionNotification", "The rest's alert failed", error)
    }
  }

  private companion object {
    const val AWAKE_MS = 5000L

    // Off and on in turn: two long pulses and a longer one.
    val END_TIMINGS = longArrayOf(0, 400, 150, 400, 150, 800)
    val END_AMPLITUDES = intArrayOf(0, 255, 0, 255, 0, 255)
    val WARNING_TIMINGS = longArrayOf(0, 60)
    val WARNING_AMPLITUDES = intArrayOf(0, 110)
  }
}
