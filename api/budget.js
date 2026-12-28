import { blobStore } from "../lib/blob-store.js";
import { createHandler } from "../lib/handler.js";

const handle = createHandler({
  store: blobStore,
  codeHashes: {
    ariel: process.env.PROFILE_ARIEL_CODE_HASH,
    elisa: process.env.PROFILE_ELISA_CODE_HASH,
  },
});

export const GET = handle;
export const PUT = handle;
