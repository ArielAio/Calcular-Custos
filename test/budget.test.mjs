import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateBudget,
  emptyBudget,
  formatInput,
  mergeBudgets,
  normalizeBudget,
  parseMoney,
  separationProgress,
  startMonth,
  upcomingReminders,
  wholePercents,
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

test("calculateBudget soma os ativos e desconta o que passou do planejado", () => {
  const { items } = budget(
    1000,
    item("a", 300, { type: "fixa", spent: 300 }),
    item("b", 100, { spent: 150 }),
    item("c", 500, { active: false }),
  );
  assert.deepEqual(calculateBudget(1000, items), {
    total: 450,
    spent: 450,
    pending: 0,
    remaining: 550,
    percent: 45,
    groups: [
      { type: "variavel", total: 150 },
      { type: "fixa", total: 300 },
    ],
  });
});

test("separação só termina quando todo item com valor foi separado", () => {
  const items = (...list) => budget(1000, ...list).items;
  const pending = items(item("a", 100, { spent: 100 }), item("b", 50, { spent: 20 }), item("c", 0), item("d", 9, { active: false }));
  assert.deepEqual(separationProgress(pending), { done: 1, count: 2, complete: false });
  assert.equal(separationProgress(items(item("a", 100, { spent: 100 }), item("c", 0))).complete, true);
  assert.equal(separationProgress([]).complete, false);
});

test("a virada do mês zera o usado e pausa o que venceu", () => {
  const january = normalizeBudget({
    salary: 1,
    month: "2027-01",
    items: [item("a", 10, { spent: 5 }), item("b", 10, { until: "2027-01" }), item("c", 10, { until: "2027-02" })],
  });
  assert.equal(startMonth(january, "2026-12"), january);
  const february = startMonth(january, "2027-02");
  assert.equal(february.month, "2027-02");
  assert.deepEqual(february.items.map(({ spent, active }) => [spent, active]), [[0, true], [0, false], [0, true]]);
});

test("item pausado volta sozinho no mês marcado", () => {
  const january = normalizeBudget({ salary: 1, month: "2027-01", items: [item("a", 10, { active: false, from: "2027-02" })] });
  assert.equal(startMonth(january, "2027-01").items[0].active, false);
  for (const month of ["2027-02", "2027-03"]) {
    const { active, from } = normalizeBudget(startMonth(january, month)).items[0];
    assert.deepEqual([active, from], [true, ""]);
  }
  assert.equal(normalizeBudget({ items: [item("b", 10, { from: "2027-02" })] }).items[0].from, "");
});

test("merge soma gastos registrados nos dois lados", () => {
  const at = (month, spent) => normalizeBudget({ salary: 1, month, items: [item("a", 100, { spent })] });
  const spent = (...versions) => mergeBudgets(...versions).items[0].spent;
  assert.equal(spent(at("2027-01", 20), at("2027-01", 30), at("2027-01", 25)), 35);
  assert.equal(spent(at("2027-01", 20), at("2027-01", 30), at("2027-01", 30)), 30);
  assert.equal(spent(at("2027-01", 20), at("2027-02", 0), at("2027-02", 30)), 30);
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

test("quinto dia útil pula domingos e feriados", () => {
  const payday = (...today) => {
    const [{ date }] = upcomingReminders([{ label: "Salário", businessDay: 5 }], new Date(...today));
    return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
  };
  assert.equal(payday(2026, 11, 29), "7/1/2027");
  assert.equal(payday(2027, 0, 7), "7/1/2027");
  assert.equal(payday(2027, 0, 8), "5/2/2027");
  assert.equal(payday(2027, 3, 1), "6/4/2027");
  assert.equal(payday(2027, 4, 1), "7/5/2027");
  assert.equal(payday(2026, 3, 1), "7/4/2026"); // Sexta-feira Santa em 3/4
});

test("porcentagens somam 100", () => {
  assert.deepEqual(wholePercents([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(wholePercents([500, 810, 440, 350, 85]).reduce((a, b) => a + b), 100);
  assert.deepEqual(wholePercents([0]), [0]);
});
