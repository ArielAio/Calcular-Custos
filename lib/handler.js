import { createHash, timingSafeEqual } from "node:crypto";
import { emptyBudget, normalizeBudget } from "../budget.js";

// Modo "separar": lista para dividir o salário no começo do mês. "acompanhar": registra gastos ao longo do mês.
export const PROFILES = {
  ariel: { name: "Ariel", mode: "separar" },
  elisa: { name: "Elisa", mode: "acompanhar" },
};
const MAX_BODY = 100_000;

export function hashCode(code) {
  const clean = String(code).toUpperCase().replace(/[^A-Z0-9]/g, "");
  return createHash("sha256").update(clean).digest("hex");
}

// store.read(perfil) -> { budget, version } | null
// store.write(perfil, budget, version) -> nova versão, ou null se outra edição chegou antes
export function createHandler({ store, codeHashes }) {
  function findProfile(request) {
    const code = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    if (!code) return null;
    const received = Buffer.from(hashCode(code), "hex");

    return Object.keys(PROFILES).find((profile) => {
      const expected = Buffer.from(codeHashes[profile] ?? "", "hex");
      return expected.length === received.length && timingSafeEqual(expected, received);
    });
  }

  async function current(profile, status = 200) {
    const saved = await store.read(profile);
    return json(status, {
      profile,
      ...PROFILES[profile],
      budget: normalizeBudget(saved?.budget ?? emptyBudget()),
      version: saved?.version ?? null,
    });
  }

  return async function handle(request) {
    const profile = findProfile(request);
    if (!profile) return json(401, { error: "Senha inválida." });
    if (request.method === "GET") return current(profile);
    if (request.method !== "PUT") return json(405, { error: "Método não permitido." });

    let body;
    try {
      const text = await request.text();
      if (text.length > MAX_BODY) return json(413, { error: "Orçamento grande demais." });
      body = JSON.parse(text);
    } catch {
      return json(400, { error: "JSON inválido." });
    }
    if (!Array.isArray(body?.budget?.items)) return json(400, { error: "Orçamento inválido." });

    const budget = normalizeBudget(body.budget);
    const version = await store.write(profile, budget, body.version ?? null);
    if (!version) return current(profile, 409);
    return json(200, { profile, ...PROFILES[profile], budget, version });
  };
}

function json(status, data) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}
