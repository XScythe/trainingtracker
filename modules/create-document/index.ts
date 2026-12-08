import { requireNativeModule } from "expo";

interface CreateDocument {
  createDocument(fileName: string, mimeType: string): Promise<string | null>;
}

/**
 * Android's "save as", suggesting this file name: the URI of the new or chosen document, which the app may then write,
 * or null when the user backed out.
 */
export const createDocument = (fileName: string, mimeType: string): Promise<string | null> =>
  requireNativeModule<CreateDocument>("CreateDocument").createDocument(fileName, mimeType);
