import { Directory, File, FileMode, Paths } from "expo-file-system";
import { ResultCode, startActivityAsync } from "expo-intent-launcher";
import type { PhotoFiles } from "../data/backup";

/**
 * Writes `text` to a file the user places and names, through Android's "save as" (the Storage Access Framework), so it
 * can go to the phone or to Drive; false when they back out. The folder picker would not do: Drive offers no folders.
 */
export async function saveToChosenFile(suggestedName: string, mimeType: string, text: string): Promise<boolean> {
  const { resultCode, data } = await startActivityAsync("android.intent.action.CREATE_DOCUMENT", {
    category: "android.intent.category.OPENABLE",
    type: mimeType,
    extra: { "android.intent.extra.TITLE": suggestedName },
  });
  if (resultCode !== ResultCode.Success || !data) return false;
  // Truncated, so choosing an existing, longer file leaves nothing of it behind.
  const handle = new File(data).open(FileMode.Truncate);
  try {
    await handle.writeBytes(new TextEncoder().encode(text));
  } finally {
    handle.close();
  }
  return true;
}

/** The text of a file the user picks; null when they back out. Any type is offered: not every app marks JSON as such. */
export async function readChosenFile(): Promise<string | null> {
  const picked = await File.pickFileAsync({});
  return picked.canceled ? null : picked.result.text();
}

/** Where `pickExercisePhoto` keeps the photos of Custom Exercises. */
const photoFolder = () => new Directory(Paths.document, "exercise-photos");

export const devicePhotoFiles: PhotoFiles = {
  async read(uri) {
    const file = new File(uri);
    return file.exists ? { fileName: file.name, base64: await file.base64() } : null;
  },
  async write(fileName, base64) {
    const folder = photoFolder();
    folder.create({ intermediates: true, idempotent: true });
    const file = new File(folder, fileName);
    await file.write(base64, { encoding: "base64" });
    return file.uri;
  },
};
