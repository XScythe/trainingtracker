package expo.modules.createdocument

import android.app.Activity
import android.content.Intent
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val REQUEST_CODE = 4109

/**
 * Android's "save as" (ACTION_CREATE_DOCUMENT), answering with the URI of the document the user placed and named.
 * expo-intent-launcher cannot: its result's `data` is the whole Intent's description, not the document's URI.
 */
class CreateDocumentModule : Module() {
  private var pending: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("CreateDocument")

    AsyncFunction("createDocument") { fileName: String, mimeType: String, promise: Promise ->
      if (pending != null) {
        throw CodedException("The file picker is already open")
      }
      val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType(mimeType)
        .putExtra(Intent.EXTRA_TITLE, fileName)
      appContext.throwingActivity.startActivityForResult(intent, REQUEST_CODE)
      pending = promise
    }

    // Resolves with null when the user backed out.
    OnActivityResult { _, payload ->
      if (payload.requestCode == REQUEST_CODE) {
        val uri = if (payload.resultCode == Activity.RESULT_OK) payload.data?.data else null
        pending?.resolve(uri?.toString())
        pending = null
      }
    }
  }
}
