// Usado nos testes e no servidor local; nada é gravado em disco.
export function createMemoryStore() {
  const saved = new Map();
  let counter = 0;

  return {
    async read(profile) {
      return structuredClone(saved.get(profile) ?? null);
    },
    async write(profile, budget, version) {
      if ((saved.get(profile)?.version ?? null) !== version) return null;
      const next = `v${++counter}`;
      saved.set(profile, { budget: structuredClone(budget), version: next });
      return next;
    },
  };
}
