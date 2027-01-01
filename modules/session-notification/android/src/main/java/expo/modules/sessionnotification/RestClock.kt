package expo.modules.sessionnotification

import android.os.Handler
import android.os.Looper
import kotlin.math.max

/**
 * Tells of a moment, a rest's end or when a set is probably done, while the process lives and the phone is awake. Their alarms do so
 * too, but Android gives an app one alarm a minute or so while the phone idles: after the one that warns, 10 seconds before a rest's
 * end, that of the end comes up to a minute late, in the middle of the next set.
 */
internal class RestClock(private val onEnd: (endsAt: Long) -> Unit) {
  private val handler = Handler(Looper.getMainLooper())
  private var endsAt: Long? = null

  fun set(endsAt: Long?, now: Long) {
    if (this.endsAt == endsAt) return
    handler.removeCallbacksAndMessages(null)
    this.endsAt = endsAt
    if (endsAt == null) return
    handler.postDelayed(
      {
        if (this.endsAt == endsAt) this.endsAt = null
        onEnd(endsAt)
      },
      max(0L, endsAt - now) + LAG_MS,
    )
  }

  private companion object {
    /** The clock of the wall may be a hair behind the one that times this. */
    const val LAG_MS = 20L
  }
}
