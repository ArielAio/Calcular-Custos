export const ITEM_TYPES = {
  variavel: "Dia a dia",
  fixa: "Contas fixas",
  temporaria: "Temporárias",
  meta: "Guardar",
};

export function emptyBudget() {
  return { salary: 0, month: "", items: [], reminders: [] };
}

export function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

// Na virada do mês, zera o que já foi usado, pausa o que tinha prazo para acabar e religa o que tinha data para voltar.
export function startMonth(budget, month) {
  if (!budget.month) return { ...budget, month };
  if (budget.month >= month) return budget;
  return {
    ...budget,
    month,
    items: budget.items.map((item) => {
      const returns = !item.active && item.from && item.from <= month;
      return {
        ...item,
        spent: 0,
        active: (item.active || returns) && !(item.until && item.until < month),
        from: returns ? "" : item.from,
      };
    }),
  };
}

export function parseMoney(value) {
  if (typeof value === "number") return toPositiveCents(value);

  const raw = String(value ?? "").trim().replace(/[^\d,.-]/g, "");
  if (!raw) return 0;

  // No Brasil o ponto separa milhar: "1.200" é mil e duzentos, mas "12.50" ainda é doze e cinquenta.
  const dotsAreThousands = raw.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(raw);
  return toPositiveCents(Number(dotsAreThousands ? raw.replace(/\./g, "").replace(",", ".") : raw));
}

function toPositiveCents(number) {
  return Number.isFinite(number) && number > 0 ? Math.round(number * 100) / 100 : 0;
}

export function formatMoney(value) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value || 0);
}

export function formatInput(value) {
  if (!value) return "";
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

// Quem passa do planejado consome o que estava livre, por isso vale o maior dos dois valores.
export function calculateBudget(salary, items) {
  const cents = (value) => Math.round(value * 100) / 100;
  const active = items.filter((item) => item.active);
  const sum = (list, value) => cents(list.reduce((total, item) => total + value(item), 0));
  const cost = (item) => Math.max(item.amount, item.spent ?? 0);
  const total = sum(active, cost);
  const spent = sum(active, (item) => item.spent ?? 0);

  return {
    total,
    spent,
    pending: cents(total - spent),
    remaining: cents(salary - total),
    percent: salary ? Math.round((total / salary) * 100) : 0,
    groups: Object.keys(ITEM_TYPES)
      .map((type) => ({ type, total: sum(active.filter((item) => item.type === type), cost) }))
      .filter((group) => group.total > 0),
  };
}

// No modo de separar, "spent" é o quanto já foi para o cofrinho. Item sem valor não entra na contagem.
export function separationProgress(items) {
  const list = items.filter((item) => item.active && item.amount > 0);
  const done = list.filter((item) => item.spent >= item.amount).length;
  return { done, count: list.length, complete: list.length > 0 && done === list.length };
}

// Porcentagens inteiras que sempre somam 100: a sobra vai para quem perdeu mais no arredondamento.
export function wholePercents(values) {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!total) return values.map(() => 0);
  const exact = values.map((value) => (value / total) * 100);
  const result = exact.map(Math.floor);
  const byLoss = exact.map((value, index) => [value - result[index], index]).sort((a, b) => b[0] - a[0]);
  const missing = 100 - result.reduce((sum, value) => sum + value, 0);
  for (const [, index] of byLoss.slice(0, missing)) result[index] += 1;
  return result;
}

// Formato único usado no app, na API e no script; a ordem fixa dos campos permite comparar por JSON.
export function normalizeBudget(input) {
  const text = (value, max) => String(value ?? "").slice(0, max);
  const list = (value) => (Array.isArray(value) ? value.filter((entry) => entry && typeof entry === "object") : []);

  return {
    salary: parseMoney(input?.salary),
    month: isMonth(input?.month) ? input.month : "",
    items: list(input?.items)
      .filter((item) => item.id)
      .slice(0, 100)
      .map((item) => ({
        id: text(item.id, 64),
        name: text(item.name, 80),
        amount: parseMoney(item.amount),
        spent: parseMoney(item.spent),
        active: item.active !== false,
        type: Object.hasOwn(ITEM_TYPES, item.type) ? item.type : "variavel",
        until: isMonth(item.until) ? item.until : "",
        from: item.active === false && isMonth(item.from) ? item.from : "",
        note: text(item.note, 160),
      })),
    reminders: list(input?.reminders)
      .slice(0, 50)
      .map((reminder) => ({
        label: text(reminder.label, 80),
        day: Number.isInteger(reminder.day) && reminder.day >= 1 && reminder.day <= 31 ? reminder.day : 0,
        date: /^\d{4}-\d{2}-\d{2}$/.test(reminder.date) ? reminder.date : "",
        businessDay:
          Number.isInteger(reminder.businessDay) && reminder.businessDay >= 1 && reminder.businessDay <= 20
            ? reminder.businessDay
            : 0,
      }))
      .filter((reminder) => reminder.label && (reminder.day || reminder.date || reminder.businessDay)),
  };
}

function isMonth(value) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value ?? "");
}

export function sameBudget(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Junta edições feitas no celular e fora dele desde a última versão em comum (base).
export function mergeBudgets(...versions) {
  const month = versions.map((budget) => budget.month).sort().at(-1);
  const [base, local, remote] = month ? versions.map((budget) => startMonth(budget, month)) : versions;
  const pick = (b, l, r) => (sameBudget(l, b) ? r : l);
  const byId = (budget) => new Map(budget.items.map((item) => [item.id, item]));
  const [baseItems, localItems, remoteItems] = [base, local, remote].map(byId);
  const items = [];

  for (const id of new Set([...remoteItems.keys(), ...localItems.keys()])) {
    const b = baseItems.get(id);
    const l = localItems.get(id);
    const r = remoteItems.get(id);

    if (l && r) {
      const merged = Object.fromEntries(Object.keys(r).map((key) => [key, pick(b?.[key], l[key], r[key])]));
      // Gastos registrados nos dois lados se somam, em vez de um apagar o outro.
      if (b && l.spent !== r.spent) merged.spent = Math.max(0, r.spent + l.spent - b.spent);
      items.push(merged);
    } else if (r && !b) {
      items.push(r);
    } else if (l && (!b || !sameBudget(l, b))) {
      items.push(l);
    }
  }

  return normalizeBudget({
    salary: pick(base.salary, local.salary, remote.salary),
    month,
    items,
    reminders: pick(base.reminders, local.reminders, remote.reminders),
  });
}

export function upcomingReminders(reminders, today = new Date()) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  return reminders
    .map((reminder) => {
      const date = reminder.date
        ? parseLocalDate(reminder.date)
        : nextInMonths(start, (year, month) =>
            reminder.businessDay ? businessDate(year, month, reminder.businessDay) : monthlyDate(year, month, reminder.day),
          );
      return { label: reminder.label, date, daysLeft: Math.round((date - start) / 86_400_000) };
    })
    .filter((reminder) => reminder.daysLeft >= 0)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

function parseLocalDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function nextInMonths(start, dateIn) {
  const current = dateIn(start.getFullYear(), start.getMonth());
  return current >= start ? current : dateIn(start.getFullYear(), start.getMonth() + 1);
}

function monthlyDate(year, month, day) {
  return new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
}

// Para pagamento de salário, sábado conta como dia útil; domingo e feriado nacional, não.
function businessDate(year, month, count) {
  const date = new Date(year, month, 1);
  for (let left = count; ; date.setDate(date.getDate() + 1)) {
    if (date.getDay() !== 0 && !isHoliday(date)) left -= 1;
    if (left === 0) return date;
  }
}

const HOLIDAYS = ["1/1", "21/4", "1/5", "7/9", "12/10", "2/11", "15/11", "20/11", "25/12"];

function isHoliday(date) {
  if (HOLIDAYS.includes(`${date.getDate()}/${date.getMonth() + 1}`)) return true;
  const goodFriday = easter(date.getFullYear());
  goodFriday.setDate(goodFriday.getDate() - 2);
  return date.getTime() === goodFriday.getTime();
}

// Domingo de Páscoa pelo algoritmo gregoriano, válido de 1900 a 2099.
function easter(year) {
  const moon = (19 * (year % 19) + 24) % 30;
  const sunday = (2 * (year % 4) + 4 * (year % 7) + 6 * moon + 5) % 7;
  let offset = moon + sunday;
  if (offset === 35 || (offset === 34 && moon === 28 && year % 19 > 10)) offset -= 7;
  return new Date(year, 2, 22 + offset);
}
