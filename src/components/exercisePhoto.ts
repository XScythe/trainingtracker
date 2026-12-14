import { Directory, File, Paths } from "expo-file-system";
import { launchImageLibraryAsync } from "expo-image-picker";

/** Where the photos of Custom Exercises are kept: in the app's documents, which the system never clears. */
export const exercisePhotoFolder = () => new Directory(Paths.document, "exercise-photos");

/** Lets the user pick a photo and keeps a copy among the app's photos; null when cancelled. */
export async function pickExercisePhoto(): Promise<string | null> {
  const result = await launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, quality: 0.7 });
  if (result.canceled) return null;
  const [asset] = result.assets;
  if (asset === undefined) return null;
  const source = new File(asset.uri);
  const folder = exercisePhotoFolder();
  folder.create({ intermediates: true, idempotent: true });
  const copy = new File(folder, `${Date.now()}-${source.name}`);
  await source.copy(copy);
  return copy.uri;
}
