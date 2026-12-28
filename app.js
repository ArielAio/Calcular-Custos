import {
  calculateBudget,
  emptyBudget,
  formatInput,
  formatMoney,
  ITEM_TYPES,
  mergeBudgets,
  newItem,
  normalizeBudget,
  parseMoney,
  sameBudget,
  upcomingReminders,
} from "./budget.js";

const STORAGE_KEY = "calcular-custos:v2";
const SAVE_DELAY = 800;
const POLL_INTERVAL = 30_000;
const $ = (selector) => document.querySelector(selector);

const loginView = $("#loginView");
const budgetView = $("#budgetView");
const loginForm = $("#loginForm");
const codeInput = $("#codeInput");
const loginError = $("#loginError");
const profileName = $("#profileName");
const syncStatus = $("#syncStatus");
const salaryInput = $("#salaryInput");
const progressFill = $("#progressFill");
const budgetStatus = $("#budgetStatus");
const itemList = $("#itemList");
const itemTemplate = $("#itemTemplate");
const installButton = $("#installButton");

let installPrompt;
let saveTimer;
let syncing = false;
let syncAgain = false;
let renderPending = false;
// { code, name, budget, base, version }: base é a última versão igual à do servidor.
let session = loadSession();

function loadSession() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!stored?.code) return null;
    return { ...stored, budget: normalizeBudget(stored.budget), base: normalizeBudget(stored.base) };
  } catch {
    return null;
  }
}

function saveSession() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

const hasUnsaved = () => !sameBudget(session.budget, session.base);

async function request(code, body) {
  const response = await fetch("/api/budget", {
    method: body ? "PUT" : "GET",
    headers: { Authorization: `Bearer ${code}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
    cache: "no-store",
  });
  if (response.status === 401) return { status: 401 };
  if (!response.ok && response.status !== 409) throw new Error(`Erro ${response.status}`);
  return { status: response.status, data: await response.json() };
}

async function sync() {
  if (!session) return;
  if (syncing) {
    syncAgain = true;
    return;
  }

  clearTimeout(saveTimer);
  syncing = true;
  const current = session;

  try {
    do {
      syncAgain = false;
      const sent = hasUnsaved() ? structuredClone(current.budget) : null;
      if (sent) setSyncStatus("Salvando…");
      const { status, data } = await request(current.code, sent && { budget: sent, version: current.version });
      if (session !== current) return;
      if (status === 401) {
        setSyncStatus("A senha mudou. Saia e entre de novo.", true);
        return;
      }
      receive(data, sent);
    } while (syncAgain || hasUnsaved());
    setSyncStatus("Sincronizado");
  } catch {
    if (session === current) {
      setSyncStatus(hasUnsaved() ? "Sem conexão. Salvo só neste celular." : "Sem conexão", true);
    }
  } finally {
    syncing = false;
    if (session && session !== current) sync();
  }
}

function receive(data, sent) {
  const remote = normalizeBudget(data.budget);
  const accepted = sent && sameBudget(remote, sent);
  const merged = accepted ? session.budget : mergeBudgets(session.base, session.budget, remote);
  const changed = !sameBudget(merged, session.budget);

  Object.assign(session, { name: data.name, budget: merged, base: remote, version: data.version });
  saveSession();
  if (changed) requestRender();
}

function setSyncStatus(text, problem = false) {
  syncStatus.textContent = text;
  syncStatus.classList.toggle("problem", problem);
}

// Não redesenha enquanto alguém digita, para não perder o foco nem o texto.
function requestRender() {
  renderPending = budgetView.contains(document.activeElement) && document.activeElement.matches("input:not([type=checkbox])");
  if (!renderPending) render();
}

budgetView.addEventListener("focusout", () => {
  setTimeout(() => {
    if (renderPending) requestRender();
  });
});

function changeBudget(patch) {
  session.budget = normalizeBudget({ ...session.budget, ...patch });
  saveSession();
  renderSummary();
  setSyncStatus("Salvando…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(sync, SAVE_DELAY);
}

function render() {
  loginView.hidden = Boolean(session);
  budgetView.hidden = !session;
  if (!session) return;

  profileName.textContent = `Olá, ${session.name}`;
  salaryInput.value = formatInput(session.budget.salary);
  itemList.replaceChildren(...session.budget.items.map(renderItem));
  renderReminders();
  renderSummary();
}

function renderItem(item) {
  const node = itemTemplate.content.firstElementChild.cloneNode(true);
  const active = node.querySelector(".item-active");
  const name = node.querySelector(".item-name");
  const amount = node.querySelector(".item-amount");
  const details = node.querySelector(".item-details");

  active.checked = item.active;
  active.setAttribute("aria-label", `Incluir ${item.name}`);
  name.value = item.name;
  amount.value = formatInput(item.amount);
  details.textContent = [ITEM_TYPES[item.type], item.note].filter(Boolean).join(" · ");
  details.hidden = !details.textContent;
  node.classList.toggle("inactive", !item.active);

  active.addEventListener("change", () => {
    node.classList.toggle("inactive", !active.checked);
    updateItem(item.id, { active: active.checked });
  });
  name.addEventListener("input", () => updateItem(item.id, { name: name.value }));
  amount.addEventListener("input", () => updateItem(item.id, { amount: parseMoney(amount.value) }));
  amount.addEventListener("blur", () => {
    amount.value = formatInput(parseMoney(amount.value));
  });
  node.querySelector(".remove-button").addEventListener("click", () => {
    changeBudget({ items: session.budget.items.filter((current) => current.id !== item.id) });
    render();
  });

  return node;
}

function updateItem(id, patch) {
  changeBudget({ items: session.budget.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) });
}

function renderReminders() {
  const reminders = upcomingReminders(session.budget.reminders);
  const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });
  $("#remindersPanel").hidden = !reminders.length;
  $("#reminderList").replaceChildren(
    ...reminders.map(({ label, date, daysLeft }) => {
      const row = document.createElement("li");
      const parts = [
        ["strong", dateFormat.format(date)],
        ["span", label],
        ["small", daysLeft === 0 ? "hoje" : daysLeft === 1 ? "amanhã" : `em ${daysLeft} dias`],
      ];
      row.append(...parts.map(([tag, text]) => Object.assign(document.createElement(tag), { textContent: text })));
      return row;
    }),
  );
}

function renderSummary() {
  const { salary, items } = session.budget;
  const result = calculateBudget(salary, items);
  const overBudget = result.remaining < 0;
  const tightBudget = !overBudget && result.percent >= 85;

  $("#totalAllocated").textContent = formatMoney(result.total);
  $("#remainingMoney").textContent = formatMoney(result.remaining);
  $("#committedPercent").textContent = `${result.percent}%`;
  progressFill.style.width = `${Math.min(result.percent, 100)}%`;
  progressFill.style.background = overBudget ? "var(--danger)" : tightBudget ? "var(--warn)" : "var(--primary)";

  budgetStatus.className = `budget-status${overBudget ? " danger" : tightBudget ? " warn" : ""}`;
  budgetStatus.textContent = overBudget
    ? `Faltam ${formatMoney(Math.abs(result.remaining))}.`
    : tightBudget
      ? `Orçamento apertado: ${formatMoney(result.remaining)} livres.`
      : `${formatMoney(result.remaining)} livres para o mês.`;
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector("button");
  const code = codeInput.value.trim();
  loginError.textContent = "";
  button.disabled = true;

  try {
    const { status, data } = await request(code);
    if (status === 401) {
      loginError.textContent = "Senha incorreta. Confira e tente de novo.";
      return;
    }
    const budget = normalizeBudget(data.budget ?? emptyBudget());
    session = { code, name: data.name, budget, base: structuredClone(budget), version: data.version };
    saveSession();
    codeInput.value = "";
    setSyncStatus("Sincronizado");
    render();
  } catch {
    loginError.textContent = "Não foi possível conectar. Verifique a internet e tente de novo.";
  } finally {
    button.disabled = false;
  }
});

$("#logoutButton").addEventListener("click", () => {
  const warning = hasUnsaved()
    ? "Há mudanças que ainda não foram sincronizadas e serão perdidas. Sair mesmo assim?"
    : "Sair deste perfil? Você vai precisar da senha para entrar de novo.";
  if (!confirm(warning)) return;
  clearTimeout(saveTimer);
  session = null;
  localStorage.removeItem(STORAGE_KEY);
  render();
});

salaryInput.addEventListener("input", () => changeBudget({ salary: parseMoney(salaryInput.value) }));
salaryInput.addEventListener("blur", () => {
  salaryInput.value = formatInput(parseMoney(salaryInput.value));
});

$("#addItemButton").addEventListener("click", () => {
  changeBudget({ items: [...session.budget.items, newItem()] });
  render();
  itemList.lastElementChild?.querySelector(".item-name")?.select();
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});

installButton.addEventListener("click", () => {
  installPrompt?.prompt();
  installPrompt = undefined;
  installButton.hidden = true;
});

document.addEventListener("visibilitychange", sync);
window.addEventListener("online", sync);
setInterval(() => {
  if (!document.hidden) sync();
}, POLL_INTERVAL);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js");
}

render();
sync();
