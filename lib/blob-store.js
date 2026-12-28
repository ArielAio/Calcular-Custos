import { BlobPreconditionFailedError, get, put } from "@vercel/blob";

const pathFor = (profile) => `perfis/${profile}.json`;

export const blobStore = {
  async read(profile) {
    const result = await get(pathFor(profile), { access: "private", useCache: false });
    if (!result) return null;
    // A leitura devolve o etag como fraco (W/"..."), mas a gravação condicional exige o forte.
    const version = result.blob.etag.replace(/^W\//, "");
    return { budget: await new Response(result.stream).json(), version };
  },

  async write(profile, budget, version) {
    try {
      const result = await put(pathFor(profile), JSON.stringify(budget), {
        access: "private",
        contentType: "application/json",
        addRandomSuffix: false,
        ...(version ? { ifMatch: version, allowOverwrite: true } : { allowOverwrite: false }),
      });
      return result.etag;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) return null;
      // Sem versão, a gravação só falha por conflito se o arquivo já existir.
      if (!version && (await this.read(profile))) return null;
      throw error;
    }
  },
};
