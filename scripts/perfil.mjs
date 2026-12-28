// Lê e grava o orçamento de um perfil pela mesma API usada no celular.
//   node scripts/perfil.mjs ler ariel arquivo.perfil.json
//   node scripts/perfil.mjs salvar ariel arquivo.perfil.json
// Os códigos ficam fora do repositório, em ~/.config/calcular-custos/codigos.json.
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const [action, profile, file] = process.argv.slice(2);
if (!["ler", "salvar"].includes(action) || !profile || !file) {
  console.error("Uso: node scripts/perfil.mjs <ler|salvar> <ariel|elisa> <arquivo.perfil.json>");
  process.exit(1);
}

const url = process.env.CUSTOS_URL || "https://calcular-custos.vercel.app";
const codes = JSON.parse(await readFile(join(homedir(), ".config/calcular-custos/codigos.json"), "utf8"));
const headers = { Authorization: `Bearer ${codes[profile]}`, "Content-Type": "application/json" };

const response =
  action === "ler"
    ? await fetch(`${url}/api/budget`, { headers })
    : await fetch(`${url}/api/budget`, { method: "PUT", headers, body: await readFile(file, "utf8") });

if (response.status === 409) {
  console.error("O perfil mudou desde a última leitura. Leia de novo e reaplique a alteração.");
  process.exit(2);
}
if (!response.ok) {
  console.error(`Erro ${response.status}: ${await response.text()}`);
  process.exit(1);
}

const { budget, version } = await response.json();
await writeFile(file, `${JSON.stringify({ version, budget }, null, 2)}\n`, { mode: 0o600 });
console.log(`${action === "ler" ? "Lido" : "Salvo"}: ${profile}, ${budget.items.length} itens.`);
