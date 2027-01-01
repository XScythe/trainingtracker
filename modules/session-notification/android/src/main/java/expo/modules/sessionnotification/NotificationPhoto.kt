package expo.modules.sessionnotification

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.net.Uri
import android.util.Log
import java.io.InputStream
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * How much of the photo shows through onto the ground. Text is `session_notification_text` on whatever comes out of it: more than
 * this and it is no longer legible over a white photo (NotificationPhotoTest).
 */
internal const val PHOTO_ALPHA = 0.25f

/**
 * A notification goes to the system in one piece, which Android bounds: a photo is posted at most this big, in two bytes a pixel,
 * about 300 KB.
 */
internal const val PHOTO_WIDTH = 480
internal const val PHOTO_HEIGHT = 320
private const val ICON_SIDE = 192

/** `width` × `height` made to fit in the bounds, in its own shape; a small one stays as it is. */
internal fun fitted(width: Int, height: Int, maxWidth: Int, maxHeight: Int): Pair<Int, Int> {
  val scale = min(1f, min(maxWidth.toFloat() / width, maxHeight.toFloat() / height))
  return (width * scale).roundToInt().coerceAtLeast(1) to (height * scale).roundToInt().coerceAtLeast(1)
}

/**
 * The Exercise's photo as the notification's ground. It is read by native code, so that it is there with the app closed. Without
 * one, or with one that cannot be read, there is none and the plain ground shows.
 */
internal class NotificationPhoto(private val context: Context) {
  private data class Key(val photo: String, val ground: Int)

  private var last: Pair<Key, Bitmap?>? = null

  /** `photo` cut square and small, for the place the system gives a picture. */
  fun square(photo: String?): Bitmap? = photo?.let {
    runCatching {
      read(it)?.let { read ->
        val side = min(read.width, read.height)
        val cut = Bitmap.createBitmap(read, (read.width - side) / 2, (read.height - side) / 2, side, side)
        Bitmap.createScaledBitmap(cut, min(side, ICON_SIDE), min(side, ICON_SIDE), true)
      }
    }.onFailure { error -> Log.w("SessionNotification", "The photo could not be drawn", error) }.getOrNull()
  }

  /** `photo` darkened onto `ground`. */
  fun on(ground: Int, photo: String?): Bitmap? {
    if (photo == null) return null
    val key = Key(photo, ground)
    last?.let { (drawn, bitmap) -> if (drawn == key) return bitmap }
    val bitmap = runCatching { read(photo)?.let { darkened(it, ground) } }
      .onFailure { Log.w("SessionNotification", "The photo could not be drawn", it) }
      .getOrNull()
    // One that could not be read is tried again: it may be there the next time.
    if (bitmap != null) last = key to bitmap
    return bitmap
  }

  private fun darkened(photo: Bitmap, ground: Int): Bitmap {
    val result = Bitmap.createBitmap(photo.width, photo.height, Bitmap.Config.RGB_565)
    val canvas = Canvas(result)
    canvas.drawColor(ground)
    canvas.drawBitmap(photo, 0f, 0f, Paint(Paint.FILTER_BITMAP_FLAG).apply { alpha = (PHOTO_ALPHA * 255).toInt() })
    return result
  }

  /** The photo scaled down to what is posted; read small where it is much bigger, not to hold all of it in memory first. */
  private fun read(photo: String): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(photo)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    val (width, height) = fitted(bounds.outWidth, bounds.outHeight, PHOTO_WIDTH, PHOTO_HEIGHT)
    val options = BitmapFactory.Options().apply {
      inSampleSize = Integer.highestOneBit((bounds.outWidth / width).coerceAtLeast(1))
      // A bundled image is taken as it is, not scaled to the screen's density.
      inScaled = false
    }
    val read = open(photo)?.use { BitmapFactory.decodeStream(it, null, options) } ?: return null
    return Bitmap.createScaledBitmap(read, width, height, true)
  }

  /** A Custom Exercise's photo is a file; a bundled one is a drawable, by the name React Native gives it. */
  private fun open(photo: String): InputStream? {
    val uri = Uri.parse(photo)
    if (uri.scheme != null) return context.contentResolver.openInputStream(uri)
    val id = context.resources.getIdentifier(photo, "drawable", context.packageName)
    return if (id == 0) null else context.resources.openRawResource(id)
  }
}
