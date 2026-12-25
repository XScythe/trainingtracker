import { requireOptionalNativeModule } from "expo";

interface SavePicture {
  /** Whether this Android lets an app add a picture without asking for a permission, as it does from version 10 on. */
  canSave(): boolean;
  /** Adds the PNG file at `uri` to the phone's pictures as `fileName`. Rejects, leaving nothing behind, when it cannot. */
  save(uri: string, fileName: string): Promise<void>;
}

/** Null where there is no such module: another platform, or a test. */
export default requireOptionalNativeModule<SavePicture>("SavePicture");
