export const ITEM_TYPES = { fixa: "Fixa", variavel: "Variável", temporaria: "Temporária", meta: "Meta" };

export function emptyBudget() {
  return { salary: 0, items: [], reminders: [] };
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

export function calculateBudget(salary, items) {
  const activeItems = items.filter((item) => item.active);
  const total = activeItems.reduce((sum, item) => sum + parseMoney(item.amount), 0);
  const remaining = parseMoney(salary) - total;
  const percent = parseMoney(salary) ? Math.round((total / parseMoney(salary)) * 100) : 0;

  return {
    total: Math.round(total * 100) / 100,
    remaining: Math.round(remaining * 100) / 100,
    percent,
    inactive: items.length - activeItems.length,
  };
}

// Formato único usado no app, na API e no script; a ordem fixa dos campos permite comparar por JSON.
export function normalizeBudget(input) {
  const text = (value, max) => String(value ?? "").slice(0, max);
  const list = (value) => (Array.isArray(value) ? value.filter((entry) => entry && typeof entry === "object") : []);

  return {
    salary: parseMoney(input?.salary),
    items: list(input?.items)
      .filter((item) => item.id)
      .slice(0, 100)
      .map((item) => ({
        id: text(item.id, 64),
        name: text(item.name, 80),
        amount: parseMoney(item.amount),
        active: item.active !== false,
        type: Object.hasOwn(ITEM_TYPES, item.type) ? item.type : "",
        note: text(item.note, 160),
      })),
    reminders: list(input?.reminders)
      .slice(0, 50)
      .map((reminder) => ({
        label: text(reminder.label, 80),
        day: Number.isInteger(reminder.day) && reminder.day >= 1 && reminder.day <= 31 ? reminder.day : 0,
        date: /^\d{4}-\d{2}-\d{2}$/.test(reminder.date) ? reminder.date : "",
      }))
      .filter((reminder) => reminder.label && (reminder.day || reminder.date)),
  };
}

export function sameBudget(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Junta edições feitas no celular e fora dele desde a última versão em comum (base).
export function mergeBudgets(base, local, remote) {
  const pick = (b, l, r) => (sameBudget(l, b) ? r : l);
  const byId = (budget) => new Map(budget.items.map((item) => [item.id, item]));
  const [baseItems, localItems, remoteItems] = [base, local, remote].map(byId);
  const items = [];

  for (const id of new Set([...remoteItems.keys(), ...localItems.keys()])) {
    const b = baseItems.get(id);
    const l = localItems.get(id);
    const r = remoteItems.get(id);

    if (l && r) {
      items.push(Object.fromEntries(Object.keys(r).map((key) => [key, pick(b?.[key], l[key], r[key])])));
    } else if (r && !b) {
      items.push(r);
    } else if (l && (!b || !sameBudget(l, b))) {
      items.push(l);
    }
  }

  return normalizeBudget({
    salary: pick(base.salary, local.salary, remote.salary),
    items,
    reminders: pick(base.reminders, local.reminders, remote.reminders),
  });
}

export function upcomingReminders(reminders, today = new Date()) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  return reminders
    .map((reminder) => {
      const date = reminder.date ? parseLocalDate(reminder.date) : nextMonthlyDate(reminder.day, start);
      return { label: reminder.label, date, daysLeft: Math.round((date - start) / 86_400_000) };
    })
    .filter((reminder) => reminder.daysLeft >= 0)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

function parseLocalDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function nextMonthlyDate(day, start) {
  const inMonth = (offset) => {
    const lastDay = new Date(start.getFullYear(), start.getMonth() + offset + 1, 0).getDate();
    return new Date(start.getFullYear(), start.getMonth() + offset, Math.min(day, lastDay));
  };
  return inMonth(0) >= start ? inMonth(0) : inMonth(1);
}

export function newItem() {
  return {
    id: crypto.randomUUID(),
    name: "Novo gasto",
    amount: 0,
    active: true,
    type: "",
    note: "",
  };
}
