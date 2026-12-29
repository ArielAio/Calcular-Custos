import {
  calculateBudget,
  emptyBudget,
  formatInput,
  formatMoney,
  ITEM_TYPES,
  mergeBudgets,
  monthKey,
  normalizeBudget,
  parseMoney,
  sameBudget,
  separationProgress,
  startMonth,
  upcomingReminders,
  wholePercents,
} from "./budget.js";

const STORAGE_KEY = "calcular-custos:v2";
const SAVE_DELAY = 800;
const POLL_INTERVAL = 30_000;
const TOAST_TIME = 6000;
const FIRST_REMINDERS = 3;
const CHART_ORDER = ["fixa", "variavel", "meta", "temporaria"];
const SUGGESTIONS = [
  ["Mercado", "variavel"],
  ["Lazer", "variavel"],
  ["Transporte", "variavel"],
  ["Aluguel", "fixa"],
  ["Internet e celular", "fixa"],
  ["Reserva", "meta"],
];
const $ = (selector) => document.querySelector(selector);

const loginView = $("#loginView");
const budgetView = $("#budgetView");
const loginForm = $("#loginForm");
const codeInput = $("#codeInput");
const loginError = $("#loginError");
const syncStatus = $("#syncStatus");
const installButton = $("#installButton");
const expenseDialog = $("#expenseDialog");
const salaryDialog = $("#salaryDialog");
const itemDialog = $("#itemDialog");

let installPrompt;
let saveTimer;
let toastTimer;
let undo;
let syncing = false;
let syncAgain = false;
let selectedGroup = null;
let showAllReminders = false;
// { code, name, mode, budget, base, version }: base é a última versão igual à do servidor.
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

const isSeparating = () => session.mode === "separar";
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
  const changed = !sameBudget(merged, session.budget) || data.mode !== session.mode;

  Object.assign(session, { name: data.name, mode: data.mode, budget: merged, base: remote, version: data.version });
  saveSession();
  if (changed) render();
}

function setSyncStatus(text, problem = false) {
  syncStatus.textContent = text;
  syncStatus.classList.toggle("problem", problem);
}

function changeBudget(patch) {
  session.budget = normalizeBudget({ ...session.budget, ...patch });
  saveSession();
  render();
  setSyncStatus("Salvando…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(sync, SAVE_DELAY);
}

function updateItem(id, patch) {
  changeBudget({ items: session.budget.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) });
}

const findItem = (id) => session.budget.items.find((item) => item.id === id);

function openCurrentMonth() {
  const budget = startMonth(session.budget, monthKey());
  if (budget !== session.budget) changeBudget(budget);
}

function el(tag, props = {}, ...children) {
  const { dataset, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  Object.assign(node.dataset, dataset);
  node.append(...children.filter((child) => child !== null && child !== ""));
  return node;
}

function monthName(key, options = { month: "long" }) {
  const [year, month] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", options).format(new Date(year, month - 1, 1));
}

function render() {
  loginView.hidden = Boolean(session);
  budgetView.hidden = !session;
  if (!session) return;

  const { salary, items } = session.budget;
  const result = calculateBudget(salary, items);
  const active = items.filter((item) => item.active);

  const separating = isSeparating();
  const progress = separationProgress(items);

  budgetView.dataset.mode = separating ? "separar" : "acompanhar";
  $(separating ? "#chartCard" : "#remindersCard").before($("#billsCard"));
  if (separating) renderSeparationHero(salary, result, progress);
  else renderHero(salary, result);
  renderStart(salary, items);
  renderDaily(separating ? [] : active.filter((item) => item.type === "variavel"));
  renderChart(salary, result);
  renderBills(separating ? active : active.filter((item) => item.type !== "variavel"));
  renderReminders();
  renderPaused(items.filter((item) => !item.active));
  $("#actionBar").hidden = separating ? !progress.count || progress.complete : !active.length;
  $("#expenseButton").hidden = separating;
  $("#separateAllButton").hidden = !separating;
}

function renderTitle() {
  const month = monthName(session.budget.month || monthKey());
  $("#monthTitle").textContent = month[0].toUpperCase() + month.slice(1);
  $("#profileName").textContent = session.name;
}

function renderStats(salary, [spentLabel, spent], [lastLabel, last]) {
  $("#salaryButton").textContent = salary ? formatMoney(salary) : "Informar";
  $("#salaryButton").setAttribute("aria-label", salary ? `Alterar salário, ${formatMoney(salary)}` : "Informar salário");
  $("#spentLabel").textContent = spentLabel;
  $("#spentTotal").textContent = formatMoney(spent);
  $("#pendingLabel").textContent = lastLabel;
  $("#pendingTotal").textContent = formatMoney(last);
}

function renderSeparationHero(salary, result, { done, count, complete }) {
  renderTitle();
  const over = salary > 0 && result.remaining < 0;
  const [year, month] = (session.budget.month || monthKey()).split("-").map(Number);
  const next = monthName(monthKey(new Date(year, month, 1)));

  $("#hero").dataset.state = !salary || !count ? "empty" : over ? "over" : "good";
  $("#heroLabel").textContent = "Total para separar";
  $("#heroValue").textContent = formatMoney(result.total);
  $("#heroStatus").textContent = !salary
    ? "Informe o salário para começar"
    : over
      ? `✕ Passa ${formatMoney(-result.remaining)} do salário`
      : complete
        ? `✓ Tudo separado. Até ${next}!`
        : done || result.spent
          ? `${done} de ${count} separados · falta ${formatMoney(result.pending)}`
          : count === 1
            ? "1 item para separar"
            : `${count} itens para separar`;
  renderStats(salary, ["Já separei", result.spent], over ? ["Falta", -result.remaining] : ["Sobra livre", salary ? result.remaining : 0]);
}

function renderHero(salary, result) {
  renderTitle();
  const over = result.remaining < 0;
  const tight = !over && result.percent >= 90;
  $("#hero").dataset.state = !salary ? "empty" : over ? "over" : tight ? "tight" : "good";
  $("#heroLabel").textContent = over ? "Passou do salário" : "Livre no mês";
  $("#heroValue").textContent = formatMoney(Math.abs(result.remaining));
  $("#heroStatus").textContent = !salary
    ? "Informe o salário para começar"
    : over
      ? "✕ Corte algum gasto para fechar o mês"
      : tight
        ? `! Mês apertado: ${result.percent}% já tem destino`
        : `✓ Mês tranquilo: ${result.percent}% já tem destino`;
  renderStats(salary, ["Já saiu", result.spent], ["Falta sair", result.pending]);
}

function renderStart(salary, items) {
  $("#startCard").hidden = Boolean(salary && items.length);
  $("#startTitle").textContent = salary ? "Agora, para onde ele vai?" : "Comece pelo salário";
  $("#startText").textContent = salary
    ? "Toque em uma sugestão ou crie a sua."
    : "Com ele, o app mostra quanto sobra no mês.";
  $("#startChips").replaceChildren(
    ...(salary
      ? SUGGESTIONS.map(([name, type]) =>
          el("button", { type: "button", className: "chip", textContent: name, onclick: () => openItem(null, { name, type }) }),
        )
      : [el("button", { type: "button", className: "chip", textContent: "Informar salário", onclick: openSalary })]),
  );
}

function rowText(item, extra = "") {
  return el(
    "span",
    { className: "row-text" },
    el("strong", { textContent: item.name }),
    extra || item.note ? el("small", { textContent: [extra, item.note].filter(Boolean).join(" · ") }) : "",
  );
}

function renderDaily(items) {
  $("#dailyCard").hidden = !items.length;
  $("#dailyList").replaceChildren(
    ...items.map((item) => {
      const left = item.amount - item.spent;
      const used = item.amount ? Math.min((item.spent / item.amount) * 100, 100) : item.spent ? 100 : 0;
      const state = left < 0 ? "over" : used >= 80 ? "tight" : "good";
      const bar = el("span", { className: "bar", dataset: { state } }, el("span"));
      bar.firstChild.style.width = `${used}%`;

      return el(
        "li",
        {},
        el(
          "button",
          { type: "button", className: "row daily", onclick: () => openItem(item) },
          el(
            "span",
            { className: "row-line" },
            el("strong", { textContent: item.name }),
            el("strong", { textContent: left < 0 ? `Passou ${formatMoney(-left)}` : formatMoney(left) }),
          ),
          bar,
          el("small", { textContent: `Usou ${formatMoney(item.spent)} de ${formatMoney(item.amount)}` }),
          item.note ? el("small", { textContent: item.note }) : "",
        ),
      );
    }),
  );
}

function renderChart(salary, result) {
  $("#chartCard").hidden = !result.total;
  const slices = CHART_ORDER.map((type) => result.groups.find((group) => group.type === type))
    .filter(Boolean)
    .map((group) => ({ ...group, label: ITEM_TYPES[group.type] }));
  if (result.remaining > 0) slices.push({ type: "livre", label: "Livre", total: result.remaining });
  if (!slices.some((slice) => slice.type === selectedGroup)) selectedGroup = null;

  const whole = slices.reduce((sum, slice) => sum + slice.total, 0);
  const percents = wholePercents(slices.map((slice) => slice.total));
  slices.forEach((slice, index) => {
    slice.share = `${percents[index]}%`;
  });
  const select = (type) => {
    selectedGroup = selectedGroup === type ? null : type;
    renderChart(salary, result);
    $(`#legend [data-type="${type}"]`)?.focus({ preventScroll: true });
  };

  const radius = 48;
  const length = 2 * Math.PI * radius;
  const gap = slices.length > 1 ? 2 : 0;
  let start = 0;
  $("#donut").replaceChildren(
    ...slices.map((slice) => {
      const size = (slice.total / whole) * length;
      const arc = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      const visible = Math.max(size - gap, 0.5);
      const attributes = {
        cx: 60,
        cy: 60,
        r: radius,
        "data-type": slice.type,
        "stroke-dasharray": `${visible} ${length - visible}`,
        "stroke-dashoffset": -start,
      };
      for (const [name, value] of Object.entries(attributes)) arc.setAttribute(name, value);
      arc.classList.toggle("faded", Boolean(selectedGroup) && selectedGroup !== slice.type);
      arc.addEventListener("click", () => select(slice.type));
      start += size;
      return arc;
    }),
  );

  const chosen = slices.find((slice) => slice.type === selectedGroup);
  $("#donutValue").textContent = chosen ? chosen.share : formatMoney(Math.round(result.total)).replace(/,00$/, "");
  $("#donutLabel").textContent = chosen ? chosen.label : "com destino";
  $("#legend").replaceChildren(
    ...slices.map((slice) => {
      const button = el(
        "button",
        { type: "button", className: "legend-row", dataset: { type: slice.type }, onclick: () => select(slice.type) },
        el("i", { className: "swatch" }),
        el("span", { textContent: slice.label }),
        el("strong", { textContent: formatMoney(slice.total) }),
        el("small", { textContent: slice.share }),
      );
      button.setAttribute("aria-pressed", String(selectedGroup === slice.type));
      return el("li", {}, button);
    }),
  );
}

const isDone = (item) => item.amount > 0 && item.spent >= item.amount;

function renderBills(items) {
  $("#billsCard").hidden = !items.length;
  const separating = isSeparating();
  const done = items.filter(isDone).length;
  $("#billsTitle").textContent = separating ? "O que separar" : "Contas e metas";
  $("#billsProgress").hidden = separating;
  $("#billsProgress").textContent =
    done === items.length ? "Tudo resolvido neste mês." : `${done} de ${items.length} resolvidas. Toque no círculo ao pagar ou guardar.`;

  $("#billsList").replaceChildren(
    ...["fixa", "temporaria", "variavel", "meta"].flatMap((type) => {
      const group = items.filter((item) => item.type === type);
      if (!group.length) return [];
      const total = calculateBudget(0, group).total;
      const title = el("h3", {}, el("span", { textContent: ITEM_TYPES[type] }));
      if (separating) title.append(el("span", { textContent: formatMoney(total) }));
      return [title, el("ul", { className: "rows" }, ...group.map(renderBill))];
    }),
  );
}

function renderBill(item) {
  const done = isDone(item);
  const verb = isSeparating() ? "separado" : item.type === "meta" ? "guardado" : "pago";
  const check = el("button", {
    type: "button",
    className: "check",
    disabled: !item.amount,
    onclick: () => {
      const before = item.spent;
      updateItem(item.id, { spent: done ? 0 : item.amount });
      if (!done) showToast(`${item.name}: ${verb}`, () => updateItem(item.id, { spent: before }));
    },
  });
  if (done) check.append(el("span", { textContent: "✓" }));
  check.setAttribute("aria-label", `Marcar ${item.name} como ${verb}`);
  check.setAttribute("aria-pressed", String(done));

  const partial =
    done || !item.spent
      ? ""
      : isSeparating()
        ? `falta separar ${formatMoney(item.amount - item.spent)}`
        : `${formatMoney(item.spent)} já saiu`;
  const until = item.until ? `até ${monthName(item.until)}` : "";
  return el(
    "li",
    { className: `bill${done ? " done" : ""}` },
    check,
    el(
      "button",
      { type: "button", className: "row", onclick: () => openItem(item) },
      rowText(item, [partial, until].filter(Boolean).join(" · ")),
      el("strong", { textContent: formatMoney(Math.max(item.amount, item.spent)) }),
    ),
  );
}

function separateAll() {
  const before = new Map(session.budget.items.map((item) => [item.id, item.spent]));
  const setSpent = (value) =>
    changeBudget({ items: session.budget.items.map((item) => (item.active ? { ...item, spent: value(item) } : item)) });
  setSpent((item) => Math.max(item.spent, item.amount));
  window.scrollTo({ top: 0 });
  showToast("Tudo separado", () => setSpent((item) => before.get(item.id) ?? item.spent));
}

function renderPaused(items) {
  $("#pausedCard").hidden = !items.length;
  $("#pausedTitle").textContent = `Pausados neste mês (${items.length})`;
  $("#pausedList").replaceChildren(
    ...items.map((item) =>
      el(
        "li",
        {},
        el(
          "button",
          { type: "button", className: "row", onclick: () => openItem(item) },
          rowText(item, item.from ? `volta em ${monthName(item.from)}` : ""),
          el("strong", { textContent: formatMoney(item.amount) }),
        ),
      ),
    ),
  );
}

function renderReminders() {
  const reminders = upcomingReminders(session.budget.reminders);
  const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });
  const visible = showAllReminders ? reminders : reminders.slice(0, FIRST_REMINDERS);
  $("#remindersCard").hidden = !reminders.length;
  $("#moreReminders").hidden = reminders.length <= FIRST_REMINDERS;
  $("#moreReminders").textContent = showAllReminders ? "Ver menos" : `Ver todas (${reminders.length})`;
  $("#reminderList").replaceChildren(
    ...visible.map(({ label, date, daysLeft }) =>
      el(
        "li",
        { className: "reminder" },
        el("strong", { textContent: dateFormat.format(date) }),
        el("span", { textContent: label }),
        el("small", { textContent: daysLeft === 0 ? "hoje" : daysLeft === 1 ? "amanhã" : `em ${daysLeft} dias` }),
      ),
    ),
  );
}

function showToast(text, onUndo) {
  undo = onUndo;
  $("#toastText").textContent = text;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, TOAST_TIME);
}

function hideToast() {
  $("#toast").hidden = true;
  undo = null;
}

$("#undoButton").addEventListener("click", () => {
  undo?.();
  hideToast();
});

// Abre a janela e chama onSave com o formulário. onSave devolve um texto de erro para mantê-la aberta.
function openDialog(dialog, { onSave, onRemove }) {
  const form = dialog.querySelector("form");
  const error = form.querySelector(".error");
  error.textContent = "";
  form.onsubmit = (event) => {
    const action = event.submitter?.value ?? "save";
    if (action === "remove") {
      if (!onRemove()) event.preventDefault();
    } else if (action === "save") {
      error.textContent = onSave(form.elements) ?? "";
      if (error.textContent) event.preventDefault();
    }
  };
  dialog.showModal();
}

for (const dialog of [expenseDialog, salaryDialog, itemDialog]) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function openSalary() {
  salaryDialog.querySelector("form").elements.salary.value = formatInput(session.budget.salary);
  openDialog(salaryDialog, { onSave: ({ salary }) => changeBudget({ salary: parseMoney(salary.value) }) });
}

function openExpense() {
  const form = expenseDialog.querySelector("form");
  const rank = (item) => (item.type === "variavel" ? 0 : 1);
  const items = session.budget.items.filter((item) => item.active).sort((a, b) => rank(a) - rank(b));
  form.reset();
  $("#expenseChips").replaceChildren(
    ...items.map((item) =>
      el(
        "label",
        { className: "chip" },
        el("input", { type: "radio", name: "item", value: item.id }),
        el("span", { textContent: item.name }),
      ),
    ),
  );
  openDialog(expenseDialog, {
    onSave: ({ amount }) => {
      const value = parseMoney(amount.value);
      const item = findItem(new FormData(form).get("item"));
      if (!value) return "Digite um valor maior que zero.";
      if (!item) return "Escolha em que você gastou.";
      updateItem(item.id, { spent: item.spent + value });
      showToast(`${formatMoney(value)} em ${item.name}`, () => {
        updateItem(item.id, { spent: Math.max(0, (findItem(item.id)?.spent ?? 0) - value) });
      });
    },
  });
}

function openItem(item, defaults = {}) {
  const initial = item ?? { name: "", amount: 0, spent: 0, type: "variavel", until: "", from: "", note: "", active: true, ...defaults };
  const fields = itemDialog.querySelector("form").elements;
  const money = ["amount", "spent"];
  const read = () => ({
    name: fields.name.value.trim(),
    amount: parseMoney(fields.amount.value),
    spent: parseMoney(fields.spent.value),
    type: fields.type.value,
    until: fields.type.value === "temporaria" ? fields.until.value : "",
    from: fields.active.checked ? "" : fields.from.value,
    note: fields.note.value.trim(),
    active: fields.active.checked,
  });
  $("#spentField").hidden = isSeparating();
  $("#amountLabel").textContent = isSeparating() ? "Quanto separar" : "Planejado no mês";
  const showMonths = () => {
    $("#untilField").hidden = fields.type.value !== "temporaria";
    $("#fromField").hidden = fields.active.checked;
  };

  $("#itemTitle").textContent = item ? "Editar" : "Adicionar";
  $("#removeButton").hidden = !item;
  for (const key of ["name", "type", "until", "from", "note", ...money]) {
    fields[key].value = money.includes(key) ? formatInput(initial[key]) : initial[key];
  }
  fields.active.checked = initial.active;
  fields.type.onchange = showMonths;
  fields.active.onchange = showMonths;
  showMonths();

  openDialog(itemDialog, {
    onSave: () => {
      const values = read();
      if (!values.name) return "Dê um nome.";
      // Se o valor diminuiu, o que já foi separado acompanha.
      if (isSeparating()) values.spent = Math.min(values.spent, values.amount);
      if (!item) {
        changeBudget({ items: [...session.budget.items, { id: crypto.randomUUID(), ...values }] });
        return;
      }
      // Só o que foi alterado aqui, para não apagar uma mudança que chegou com a janela aberta.
      const changed = Object.entries(values).filter(([key, value]) => value !== item[key]);
      if (changed.length) updateItem(item.id, Object.fromEntries(changed));
    },
    onRemove: () => {
      if (!confirm(`Excluir "${item.name}"?`)) return false;
      changeBudget({ items: session.budget.items.filter((current) => current.id !== item.id) });
      return true;
    },
  });
}

$("#salaryButton").addEventListener("click", openSalary);
$("#expenseButton").addEventListener("click", openExpense);
$("#separateAllButton").addEventListener("click", separateAll);
$("#addItemButton").addEventListener("click", () => openItem(null));
$("#moreReminders").addEventListener("click", () => {
  showAllReminders = !showAllReminders;
  renderReminders();
});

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
    session = { code, name: data.name, mode: data.mode, budget, base: structuredClone(budget), version: data.version };
    saveSession();
    codeInput.value = "";
    setSyncStatus("Sincronizado");
    render();
    openCurrentMonth();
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
  hideToast();
  render();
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

async function refresh() {
  await sync();
  if (session) openCurrentMonth();
}

// Envia e busca os dados e, com conexão, recarrega a página para pegar também a versão mais nova do app.
$("#refreshButton").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  setSyncStatus("Atualizando…");
  while (syncing) await new Promise((resolve) => setTimeout(resolve, 100));
  await sync();
  if (syncStatus.classList.contains("problem")) button.disabled = false;
  else location.reload();
});

document.addEventListener("visibilitychange", refresh);
window.addEventListener("online", refresh);
setInterval(() => {
  if (!document.hidden) refresh();
}, POLL_INTERVAL);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js");
}

render();
refresh();
