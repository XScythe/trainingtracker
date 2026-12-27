import { Directory, File } from "expo-file-system";
import gallery from "../../modules/save-picture";

/** Whether a picture goes to the gallery, unasked. */
export const savesToGallery = (): boolean => gallery?.canSave() ?? false;

/**
 * Saves a PNG file of the app's where the browser's attachment picker finds it first: in the gallery, as its newest picture. Before Android 10
 * that takes a permission, so there it goes into a folder the user picks. Rejects, leaving no file, when it is not saved.
 */
export async function savePicture(uri: string, fileName: string): Promise<void> {
  if (gallery && savesToGallery()) return gallery.save(uri, fileName);
  const folder = await Directory.pickDirectoryAsync();
  const saved = folder.createFile(fileName, "image/png");
  try {
    await saved.write(await new File(uri).bytes());
  } catch (error) {
    saved.delete();
    throw error;
  }
}
