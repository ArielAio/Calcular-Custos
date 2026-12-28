import assert from "node:assert/strict";
import { test } from "node:test";
import { createHandler, hashCode } from "../lib/handler.js";
import { createMemoryStore } from "../lib/memory-store.js";

function setup() {
  const handle = createHandler({
    store: createMemoryStore(),
    codeHashes: { ariel: hashCode("AAAA-1111"), elisa: hashCode("BBBB-2222") },
  });
  return async (method, code, body) => {
    const response = await handle(
      new Request("http://localhost/api/budget", {
        method,
        headers: code ? { authorization: `Bearer ${code}` } : {},
        body: body && JSON.stringify(body),
      }),
    );
    return { status: response.status, data: await response.json() };
  };
}

const budget = (amount) => ({ salary: 100, items: [{ id: "a", name: "A", amount, active: true }] });

test("recusa sem código, com código errado ou sem configuração", async () => {
  const call = setup();
  assert.equal((await call("GET")).status, 401);
  assert.equal((await call("GET", "ERRADO")).status, 401);
  const unconfigured = createHandler({ store: createMemoryStore(), codeHashes: {} });
  const request = new Request("http://localhost/", { headers: { authorization: "Bearer undefined" } });
  assert.equal((await unconfigured(request)).status, 401);
});

test("cada código acessa só o próprio perfil", async () => {
  const call = setup();
  assert.equal((await call("PUT", "aaaa1111", { budget: budget(10), version: null })).status, 200);
  assert.equal((await call("GET", "AAAA-1111")).data.budget.items[0].amount, 10);
  const elisa = await call("GET", "BBBB-2222");
  assert.equal(elisa.data.name, "Elisa");
  assert.deepEqual(elisa.data.budget.items, []);
});

test("versão antiga recebe 409 com o orçamento atual", async () => {
  const call = setup();
  const first = await call("PUT", "AAAA-1111", { budget: budget(10), version: null });
  await call("PUT", "AAAA-1111", { budget: budget(20), version: first.data.version });
  const stale = await call("PUT", "AAAA-1111", { budget: budget(30), version: first.data.version });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.budget.items[0].amount, 20);
});

test("recusa corpo inválido", async () => {
  const call = setup();
  assert.equal((await call("PUT", "AAAA-1111", { budget: {} })).status, 400);
  assert.equal((await call("PUT", "AAAA-1111", { budget: { items: "x" } })).status, 400);
});
