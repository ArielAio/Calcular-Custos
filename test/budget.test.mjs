import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateBudget,
  emptyBudget,
  formatInput,
  mergeBudgets,
  normalizeBudget,
  parseMoney,
  upcomingReminders,
} from "../budget.js";

const item = (id, amount, extra = {}) => ({ id, name: id, amount, active: true, ...extra });
const budget = (salary, ...items) => normalizeBudget({ salary, items });

test("parseMoney entende valores brasileiros", () => {
  assert.equal(parseMoney("R$ 950,50"), 950.5);
  assert.equal(parseMoney("1.200,99"), 1200.99);
  assert.equal(parseMoney("1.200"), 1200);
  assert.equal(parseMoney("1.234.567"), 1234567);
  assert.equal(parseMoney("12.50"), 12.5);
  assert.equal(parseMoney("-30"), 0);
  assert.equal(parseMoney(123.45), 123.45);
  assert.equal(parseMoney(1.234), 1.23);
});

test("o valor mostrado no campo é lido de volta igual", () => {
  for (const value of [5, 123.45, 1200, 1850.5, 1234567]) assert.equal(parseMoney(formatInput(value)), value);
});

test("calculateBudget soma só os ativos", () => {
  assert.deepEqual(calculateBudget(950, [item("a", 300), item("b", 60), item("c", 500, { active: false })]), {
    total: 360,
    remaining: 590,
    percent: 38,
    inactive: 1,
  });
});

test("gastos apagados não voltam e valores não são trocados", () => {
  assert.deepEqual(normalizeBudget({ salary: 950, items: [] }), { ...emptyBudget(), salary: 950 });
  const saved = normalizeBudget({ salary: 950, items: [item("reserva", 100)] });
  assert.deepEqual(saved.items.map(({ id, amount }) => [id, amount]), [["reserva", 100]]);
  assert.deepEqual(normalizeBudget(saved), saved);
});

test("merge preserva edições dos dois lados", () => {
  const base = budget(1000, item("a", 10), item("b", 20), item("c", 30));
  const local = budget(1000, item("a", 11), item("c", 30), item("novo", 5));
  const remote = budget(2000, item("a", 10, { name: "A" }), item("b", 20), item("d", 40));
  const merged = mergeBudgets(base, local, remote);

  assert.equal(merged.salary, 2000);
  assert.deepEqual(merged.items.map(({ id, name, amount }) => [id, name, amount]), [
    ["a", "A", 11],
    ["d", "d", 40],
    ["novo", "novo", 5],
  ]);
});

test("lembretes mostram a próxima data", () => {
  const list = upcomingReminders(
    [
      { label: "Pagamento", day: 5 },
      { label: "Fim do mês", day: 31 },
      { label: "Passado", date: "2027-01-10" },
      { label: "Parcela", date: "2027-02-10" },
    ],
    new Date(2027, 1, 10, 22),
  );
  assert.deepEqual(list.map(({ label, daysLeft }) => [label, daysLeft]), [
    ["Parcela", 0],
    ["Fim do mês", 18],
    ["Pagamento", 23],
  ]);
});
