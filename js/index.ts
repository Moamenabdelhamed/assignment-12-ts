type Status = "todo" | "in-progress" | "completed";
type Priority = "low" | "medium" | "high";

interface Task {
  id: string;
  title: string;
  priority: Priority;
  dueDate: string;
  description: string;
  status: Status;
  number?: number;
  createdAt?: number;
}

const statuses: readonly Status[] = ["todo", "in-progress", "completed"];
const statusLabels: Record<Status, string> = {
  todo: "To Do",
  "in-progress": "In Progress",
  completed: "Completed",
};
const storageKey = "route-kanban-tasks-v1";
const deletedKey = "route-kanban-last-deleted-v1";

function element<T extends HTMLElement>(id: string): T {
  const result = document.getElementById(id);
  if (!result) throw new Error(`Missing element: ${id}`);
  return result as T;
}

function isTask(value: unknown): value is Task {
  if (!value || typeof value !== "object") return false;
  const task = value as Partial<Task>;
  return typeof task.id === "string" && typeof task.title === "string" &&
    typeof task.description === "string" && typeof task.dueDate === "string" &&
    (task.priority === "low" || task.priority === "medium" || task.priority === "high") &&
    statuses.includes(task.status as Status);
}

function loadTasks(): Task[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(stored) ? stored.filter(isTask) : [];
  } catch {
    return [];
  }
}

let tasks: Task[] = loadTasks();
let lastDeleted: Task | null = loadDeletedTask();
for (const [index, task] of tasks.entries()) {
  task.number ??= index + 1;
  task.createdAt ??= Number(task.id.split("-")[0]) || Date.now();
}
let editingId: string | null = null;
let deletingId: string | null = null;
let draggedId: string | null = null;
let notificationTimer: number | undefined;

const modal = element<HTMLDialogElement>("task-modal");
const deleteModal = element<HTMLDialogElement>("delete-modal");
const form = element<HTMLFormElement>("task-form");
const titleInput = element<HTMLInputElement>("task-title");
const priorityInput = element<HTMLSelectElement>("task-priority");
const dateInput = element<HTMLInputElement>("task-due-date");
const dateError = element<HTMLSpanElement>("date-error");
const descriptionInput = element<HTMLTextAreaElement>("task-description");
const count = element<HTMLSpanElement>("description-count");
const error = element<HTMLDivElement>("form-error");
const notification = element<HTMLDivElement>("notification");
const restoreButton = element<HTMLButtonElement>("restore-task");

function loadDeletedTask(): Task | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(deletedKey) ?? "null");
    return isTask(value) ? value : null;
  } catch {
    return null;
  }
}

function updateRestoreButton(): void {
  restoreButton.hidden = lastDeleted === null;
}

function notify(message: string): void {
  notification.textContent = message;
  notification.hidden = false;
  window.clearTimeout(notificationTimer);
  notificationTimer = window.setTimeout(() => { notification.hidden = true; }, 2800);
}

function saveTasks(message: string): void {
  let saved = true;
  try {
    localStorage.setItem(storageKey, JSON.stringify(tasks));
  } catch {
    saved = false;
  }
  renderBoard();
  notify(saved ? message : "Changes could not be saved to LocalStorage.");
}

function icon(className: string): HTMLElement {
  const node = document.createElement("i");
  node.className = `fa-solid ${className}`;
  node.setAttribute("aria-hidden", "true");
  return node;
}

function actionButton(label: string, iconClass: string, extraClass: string, action: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `icon-button ${extraClass}`;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.append(icon(iconClass));
  button.addEventListener("click", action);
  return button;
}

function formatDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? date :
    parsed.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function localDateString(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

type DueState = "none" | "soon" | "overdue";

function dueState(task: Task): DueState {
  if (!task.dueDate || task.status === "completed") return "none";
  const [year, month, day] = task.dueDate.split("-").map(Number);
  const today = new Date();
  const dueDay = Date.UTC(year, month - 1, day);
  const currentDay = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((dueDay - currentDay) / 86400000);
  if (days <= 0) return "overdue";
  return days <= 2 ? "soon" : "none";
}

function relativeTime(timestamp: number): string {
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

function transitionButton(task: Task, status: Status, label: string, iconClass: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `transition-button ${status}`;
  button.append(icon(iconClass), label);
  button.addEventListener("click", () => moveTask(task.id, status));
  return button;
}

function moveTask(id: string, status: Status): void {
  const task = tasks.find(item => item.id === id);
  if (!task || task.status === status) return;
  task.status = status;
  saveTasks(`Task moved to ${statusLabels[status]}.`);
}

function createCard(task: Task): HTMLElement {
  const card = document.createElement("article");
  card.className = task.status === "completed" ? "task-card is-completed" : "task-card";
  const due = dueState(task);
  if (due === "overdue") card.classList.add("is-overdue");
  card.draggable = true;
  const top = document.createElement("div");
  top.className = "card-top";
  const identifier = document.createElement("span");
  identifier.className = `card-number ${task.status}`;
  identifier.textContent = `#${String(task.number ?? 1).padStart(3, "0")}`;
  const actions = document.createElement("div");
  actions.className = "card-actions";
  actions.append(
    actionButton("Edit task", "fa-pen", "", () => openForm(task.status, task.id)),
    actionButton("Delete task", "fa-trash", "delete", () => openDelete(task.id)),
  );
  top.append(identifier, actions);
  card.append(top);
  const heading = document.createElement("h3");
  heading.textContent = task.title;
  card.append(heading);
  if (task.description) {
    const description = document.createElement("p");
    description.className = "task-description";
    description.textContent = task.description;
    card.append(description);
  }
  const meta = document.createElement("div");
  meta.className = "card-meta";
  const priority = document.createElement("span");
  priority.className = `priority ${task.priority}`;
  priority.textContent = `${task.priority} priority`;
  meta.append(priority);
  if (due !== "none") {
    const badge = document.createElement("span");
    badge.className = `due-badge ${due}`;
    if (due === "overdue") badge.append(icon("fa-triangle-exclamation"), " Overdue");
    else badge.textContent = "Due Soon";
    meta.append(badge);
  }
  if (task.status === "completed") {
    const done = document.createElement("span");
    done.className = "done-badge";
    done.append(icon("fa-check"), " Done");
    meta.append(done);
  }
  card.append(meta);
  const timing = document.createElement("div");
  timing.className = "card-timing";
  if (task.dueDate) {
    const dueDate = document.createElement("span");
    dueDate.className = `card-due-date ${due}`;
    const calendar = icon("fa-calendar");
    calendar.className = "fa-regular fa-calendar";
    dueDate.append(calendar, ` ${formatDate(task.dueDate)}`);
    timing.append(dueDate);
  }
  const created = document.createElement("span");
  created.title = new Date(task.createdAt ?? Date.now()).toLocaleString();
  created.dataset.createdAt = String(task.createdAt ?? Date.now());
  const clock = icon("fa-clock");
  clock.className = "fa-regular fa-clock";
  created.append(clock, ` ${relativeTime(task.createdAt ?? Date.now())}`);
  timing.append(created);
  card.append(timing);
  const transitions = document.createElement("div");
  transitions.className = "card-transitions";
  if (task.status === "todo") {
    transitions.append(transitionButton(task, "in-progress", "Start", "fa-play"),
      transitionButton(task, "completed", "Complete", "fa-check"));
  } else if (task.status === "in-progress") {
    transitions.append(transitionButton(task, "todo", "To Do", "fa-rotate-left"),
      transitionButton(task, "completed", "Complete", "fa-check"));
  } else {
    transitions.append(transitionButton(task, "todo", "To Do", "fa-rotate-left"),
      transitionButton(task, "in-progress", "Start", "fa-play"));
  }
  card.append(transitions);
  card.addEventListener("dragstart", event => {
    draggedId = task.id;
    event.dataTransfer?.setData("text/plain", task.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  });
  card.addEventListener("dragend", () => {
    draggedId = null;
    document.querySelectorAll(".drag-over").forEach(column => column.classList.remove("drag-over"));
  });
  return card;
}

function renderBoard(): void {
  for (const status of statuses) {
    const list = element<HTMLDivElement>(`tasks-${status}`);
    const column = list.closest<HTMLElement>(".column");
    const matching = tasks.filter(task => task.status === status);
    const counter = column?.querySelector(".task-count");
    if (counter) counter.textContent = `${matching.length} ${matching.length === 1 ? "task" : "tasks"}`;
    list.replaceChildren();
    if (matching.length) {
      list.append(...matching.map(createCard));
    } else {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      const label = document.createElement("p");
      label.textContent = "No tasks yet";
      const hint = document.createElement("small");
      hint.textContent = "Click + to add one";
      empty.append(icon("fa-folder-open"), label, hint);
      list.append(empty);
    }
  }
}

function updateCount(): void {
  count.textContent = `${descriptionInput.value.length}/500`;
}

function openForm(status: Status = "todo", id: string | null = null): void {
  editingId = id;
  form.reset();
  error.hidden = true;
  dateError.hidden = true;
  dateInput.classList.remove("invalid");
  dateInput.removeAttribute("aria-invalid");
  const task = tasks.find(item => item.id === id);
  if (task) {
    titleInput.value = task.title;
    priorityInput.value = task.priority;
    dateInput.value = task.dueDate;
    descriptionInput.value = task.description;
  }
  element("modal-title").textContent = task ? "Edit Task" : "Create New Task";
  const submit = element<HTMLButtonElement>("submit-btn");
  submit.replaceChildren(icon(task ? "fa-check" : "fa-plus"), task ? " Save Changes" : " Add Task");
  form.dataset.status = status;
  updateCount();
  modal.showModal();
  titleInput.focus();
}

function openDelete(id: string): void {
  const task = tasks.find(item => item.id === id);
  if (!task) return;
  deletingId = id;
  element("delete-message").textContent = `Delete “${task.title}”? You can restore the most recently deleted task.`;
  deleteModal.showModal();
}

element("add-task-btn").addEventListener("click", () => openForm());
element("close-modal-btn").addEventListener("click", () => modal.close());
element("cancel-btn").addEventListener("click", () => modal.close());
descriptionInput.addEventListener("input", updateCount);
dateInput.addEventListener("input", () => {
  dateError.hidden = true;
  dateInput.classList.remove("invalid");
  dateInput.removeAttribute("aria-invalid");
});
form.addEventListener("submit", event => {
  event.preventDefault();
  const title = titleInput.value.trim();
  if (!title) {
    error.textContent = "Please enter a task title.";
    error.hidden = false;
    titleInput.focus();
    return;
  }
  if (dateInput.value && dateInput.value < localDateString()) {
    dateError.hidden = false;
    dateInput.classList.add("invalid");
    dateInput.setAttribute("aria-invalid", "true");
    dateInput.focus();
    return;
  }
  const details = {
    title,
    priority: priorityInput.value as Priority,
    dueDate: dateInput.value,
    description: descriptionInput.value.trim(),
  };
  const existing = tasks.find(task => task.id === editingId);
  if (existing) {
    Object.assign(existing, details);
  } else {
    tasks.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      ...details,
      number: Math.max(0, ...tasks.map(task => task.number ?? 0), lastDeleted?.number ?? 0) + 1,
      createdAt: Date.now(),
      status: (form.dataset.status ?? "todo") as Status,
    });
  }
  modal.close();
  saveTasks(existing ? "Task updated." : "Task added.");
  editingId = null;
});
element("cancel-delete").addEventListener("click", () => deleteModal.close());
element("confirm-delete").addEventListener("click", () => {
  if (deletingId) {
    lastDeleted = tasks.find(task => task.id === deletingId) ?? null;
    try {
      localStorage.setItem(deletedKey, JSON.stringify(lastDeleted));
    } catch {
      notify("Could not save the deleted task for restoration.");
      return;
    }
    tasks = tasks.filter(task => task.id !== deletingId);
    deletingId = null;
    deleteModal.close();
    updateRestoreButton();
    saveTasks("Task deleted.");
  }
});
restoreButton.addEventListener("click", () => {
  if (!lastDeleted) return;
  if (!tasks.some(task => task.id === lastDeleted?.id)) tasks.push(lastDeleted);
  lastDeleted = null;
  try {
    localStorage.removeItem(deletedKey);
  } catch {
    notify("Could not update LocalStorage.");
  }
  updateRestoreButton();
  saveTasks("Task restored.");
});

document.querySelectorAll<HTMLElement>(".column").forEach(column => {
  column.addEventListener("dragover", event => {
    if (!draggedId) return;
    event.preventDefault();
    column.classList.add("drag-over");
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  });
  column.addEventListener("dragleave", event => {
    if (!(event.relatedTarget instanceof Node) || !column.contains(event.relatedTarget)) {
      column.classList.remove("drag-over");
    }
  });
  column.addEventListener("drop", event => {
    event.preventDefault();
    column.classList.remove("drag-over");
    if (draggedId && statuses.includes(column.dataset.status as Status)) {
      moveTask(draggedId, column.dataset.status as Status);
    }
    draggedId = null;
  });
});

updateRestoreButton();
renderBoard();
let renderedDay = localDateString();
window.setInterval(() => {
  const today = localDateString();
  if (today !== renderedDay) {
    renderedDay = today;
    renderBoard();
  }
  document.querySelectorAll<HTMLElement>("[data-created-at]").forEach(node => {
    if (node.lastChild) node.lastChild.textContent = ` ${relativeTime(Number(node.dataset.createdAt))}`;
  });
}, 60000);
