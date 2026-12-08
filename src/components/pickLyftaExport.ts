import { File } from "expo-file-system";

/** What Android may call an xlsx file: its own type, or only bytes when the app that saved it did not say. */
const XLSX_TYPES = ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"];

/** Lets the user pick the file Lyfta exported and reads it; null when cancelled. */
export async function pickLyftaExport(): Promise<Uint8Array | null> {
  const picked = await File.pickFileAsync({ mimeTypes: XLSX_TYPES });
  return picked.canceled ? null : picked.result.bytes();
}
