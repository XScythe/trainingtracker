package expo.modules.savepicture

import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException

/**
 * Adds a picture of the app's own to the phone's gallery. From Android 10 on an app may do so through MediaStore without any permission;
 * expo-media-library asks for one to read them all.
 */
class SavePictureModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SavePicture")

    Function("canSave") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q }

    AsyncFunction("save") { uri: String, fileName: String ->
      val path = Uri.parse(uri).path ?: throw CodedException("Not a file: $uri")
      save(File(path), fileName)
    }
  }

  private fun save(picture: File, fileName: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      throw CodedException("Adding a picture needs Android 10")
    }
    val resolver = (appContext.reactContext ?: throw Exceptions.ReactContextLost()).contentResolver
    val values = ContentValues().apply {
      put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
      put(MediaStore.Images.Media.MIME_TYPE, "image/png")
      put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES)
      // Seen by no other app until it is whole.
      put(MediaStore.Images.Media.IS_PENDING, 1)
    }
    val added = resolver.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
      ?: throw CodedException("The picture could not be added")
    try {
      val output = resolver.openOutputStream(added) ?: throw IOException("The picture could not be opened")
      output.use { to -> picture.inputStream().use { from -> from.copyTo(to) } }
      resolver.update(added, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
    } catch (error: Exception) {
      resolver.delete(added, null, null)
      throw error
    }
  }
}
