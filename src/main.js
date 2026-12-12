import "./styles.css";
import { supabase, cloudConfigured } from "./lib/supabase.js";
import { icon } from "./lib/icons.js";
import { fetchOwnedRows } from "./lib/cloud.js";
import {
  DEPARTMENTS,
  TASK_STATUSES,
  STUDENT_STATUSES,
  escapeHtml as esc,
  initials,
  localDate,
  filterStudents,
  validateStudent,
  validateTask,
  getTaskTiming,
  sortTasks,
  prepareImport,
  serializeStudents,
  validateWorkspace,
} from "./lib/domain.js";
import {
  readLocal,
  writeLocal,
  resetLocal,
  clearLocal,
  downloadFile,
  LOCAL_KEY,
} from "./lib/store.js";

const $ = (selector) => document.querySelector(selector);
const now = new Date();
let workspace = {
  version: 1,
  students: [],
  tasks: [],
  profile: {},
  activity: [],
};
let mode = "local",
  user = null,
  view = "dashboard",
  query = "",
  departmentFilter = "Semua",
  studentStatus = "Semua",
  taskFilter = "Semua",
  taskQuery = "",
  taskDateFilter = "",
  calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1),
  importPreview = null,
  toastTimer,
  storageError = "",
  loading = false;
let lastFocus = null;
let suppressAuthEvents = false;
let sessionRevision = 0;
const emptyWorkspace = () => ({
  version: 1,
  students: [],
  tasks: [],
  profile: {},
  activity: [],
});
const sameSession = (revision, accountId) =>
  mode === "cloud" && sessionRevision === revision && user?.id === accountId;
function activateCloudSession(account) {
  sessionRevision++;
  user = account;
  mode = "cloud";
  workspace = emptyWorkspace();
  storageError = "";
}
const labels = {
  dashboard: "Overview",
  students: "Data mahasiswa",
  tasks: "Tugas & rencana",
  departments: "Program studi",
  settings: "Pengaturan",
};
const statusClass = (status) =>
  status === "Aktif" || status === "Selesai"
    ? "green"
    : status === "Cuti" || status === "Sedang dikerjakan"
      ? "amber"
      : "slate";
const statusBadge = (status) =>
  `<span class="badge ${statusClass(status)}"><i></i>${esc(status)}</span>`;
const shortDate = (date, options = { day: "numeric", month: "short" }) =>
  date
    ? new Intl.DateTimeFormat("id-ID", options).format(
        new Date(`${date.slice(0, 10)}T12:00:00`),
      )
    : "Tanpa tenggat";
const shortName = () =>
  workspace.profile.full_name?.trim().split(/\s+/)[0] || "teman belajar";
const accountName = () =>
  workspace.profile.full_name || user?.email?.split("@")[0] || "Workspace saya";
const formatCount = (count) => String(count).padStart(2, "0");

function toast(message, error = false) {
  const element = $("#toast");
  element.textContent = message;
  element.className = `show ${error ? "error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    element.className = "";
  }, 5000);
}
function showDialog(content, className = "") {
  closeDialog();
  lastFocus = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.id = "appDialog";
  dialog.className = className;
  dialog.setAttribute("aria-labelledby", "dialogTitle");
  dialog.innerHTML = `<button type="button" class="icon-button dialog-close" data-action="close-dialog" aria-label="Tutup dialog">${icon("close")}</button>${content}`;
  document.body.append(dialog);
  dialog.addEventListener("close", () => {
    dialog.remove();
    lastFocus?.focus();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        dialog.close();
    }
  });
  dialog.showModal();
}
function closeDialog() {
  const dialog = $("#appDialog");
  if (dialog) dialog.close();
}
function confirmAction({
  title,
  description,
  label = "Hapus",
  action,
  danger = true,
}) {
  showDialog(
    `<div class="dialog-symbol ${danger ? "red" : "purple"}">${icon(danger ? "trash" : "info")}</div><h2 id="dialogTitle">${esc(title)}</h2><p class="dialog-description">${esc(description)}</p><div class="form-error" role="alert"></div><div class="form-actions"><button class="button secondary" data-action="close-dialog">Batal</button><button class="button ${danger ? "danger" : "primary"}" id="confirmAction">${esc(label)}</button></div>`,
    "compact-dialog",
  );
  const ownDialog = $("#appDialog");
  $("#confirmAction").onclick = async (event) => {
    event.currentTarget.disabled = true;
    try {
      await action();
      if (ownDialog.isConnected) ownDialog.close();
    } catch (error) {
      if (ownDialog.isConnected) {
        ownDialog.querySelector(".form-error").textContent = error.message;
        ownDialog.querySelector("#confirmAction").disabled = false;
      }
    }
  };
}
function handleFailure(error, message = "Perubahan belum tersimpan.") {
  console.error(message, error);
  toast(`${message} ${error.message || "Silakan coba lagi."}`, true);
}
function navTo(next, options = {}) {
  view = next;
  if (options.department) departmentFilter = options.department;
  if (options.taskDate !== undefined) taskDateFilter = options.taskDate;
  $("#app")?.classList.remove("menu-open");
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
}
function saveLocal(next, description) {
  if (mode !== "local" || storageError)
    throw new Error(
      "Pulihkan penyimpanan melalui Pengaturan sebelum mengubah data.",
    );
  const activity = [
    {
      id: crypto.randomUUID(),
      description,
      created_at: new Date().toISOString(),
    },
    ...next.activity,
  ].slice(0, 30);
  writeLocal({ ...next, activity });
  workspace = { ...next, activity };
  storageError = "";
}
async function loadCloud() {
  const revision = sessionRevision,
    accountId = user?.id;
  if (mode !== "cloud" || !accountId) return false;
  loading = true;
  render();
  try {
    const [students, tasks, profile] = await Promise.all([
      fetchOwnedRows(
        supabase,
        "student_records",
        "id,nim,full_name,department,email,status,created_at",
        accountId,
      ),
      fetchOwnedRows(
        supabase,
        "academic_tasks",
        "id,title,course_name,description,status,is_demo,due_date,created_at",
        accountId,
      ),
      supabase
        .from("student_profiles")
        .select("full_name,nim,study_program,email")
        .eq("user_id", accountId)
        .maybeSingle(),
    ]);
    if (!sameSession(revision, accountId)) return false;
    if (profile.error) throw profile.error;
    workspace = {
      version: 1,
      students,
      tasks,
      profile: profile.data || {},
      activity: [],
    };
    storageError = "";
    return true;
  } catch (error) {
    if (sameSession(revision, accountId))
      storageError = error.message?.includes("lebih dari")
        ? error.message
        : "Data cloud belum dapat dimuat. Periksa koneksi dan skema Supabase, lalu coba lagi.";
    return false;
  } finally {
    if (sameSession(revision, accountId)) {
      loading = false;
      render();
    }
  }
}
async function mutate(collection, record, id = "") {
  if (id && !workspace[collection].some((item) => item.id === id)) {
    throw new Error(
      "Data sudah berubah atau dihapus. Tutup formulir dan muat ulang daftar.",
    );
  }
  if (storageError && mode === "local")
    throw new Error(
      "Pulihkan penyimpanan melalui Pengaturan sebelum mengubah data.",
    );
  const table =
    collection === "students" ? "student_records" : "academic_tasks";
  const description = `${id ? "Memperbarui" : "Menambahkan"} ${collection === "students" ? "mahasiswa" : "tugas"}: ${record.full_name || record.title}`;
  if (mode === "cloud") {
    const revision = sessionRevision,
      accountId = user.id;
    const payload = { ...record, user_id: accountId };
    const request = id
      ? supabase
          .from(table)
          .update(payload)
          .eq("id", id)
          .eq("user_id", accountId)
      : supabase.from(table).insert(payload);
    const { data, error } = await request.select("id").single();
    if (!sameSession(revision, accountId)) return false;
    if (error || !data?.id)
      throw new Error(
        error?.code === "23505"
          ? "NIM sudah digunakan pada akun ini."
          : "Perubahan tidak dikonfirmasi. Data mungkin sudah dihapus atau tidak dapat diakses. Muat ulang lalu coba lagi.",
      );
    await loadCloud();
    if (!sameSession(revision, accountId)) return false;
  } else {
    const list = id
      ? workspace[collection].map((item) =>
          item.id === id ? { ...item, ...record } : item,
        )
      : [
          {
            ...record,
            id: crypto.randomUUID(),
            created_at: new Date().toISOString(),
          },
          ...workspace[collection],
        ];
    saveLocal({ ...workspace, [collection]: list }, description);
    render();
  }
  return true;
}
async function removeRecord(collection, id) {
  const record = workspace[collection].find((item) => item.id === id);
  if (!record) return false;
  if (mode === "cloud") {
    const revision = sessionRevision,
      accountId = user.id;
    const { data, error } = await supabase
      .from(collection === "students" ? "student_records" : "academic_tasks")
      .delete()
      .eq("id", id)
      .eq("user_id", accountId)
      .select("id")
      .single();
    if (!sameSession(revision, accountId)) return false;
    if (error || !data?.id)
      throw new Error(
        "Penghapusan tidak dikonfirmasi. Data mungkin sudah dihapus atau tidak dapat diakses. Muat ulang lalu coba lagi.",
      );
    await loadCloud();
    if (!sameSession(revision, accountId)) return false;
  } else
    saveLocal(
      {
        ...workspace,
        [collection]: workspace[collection].filter((item) => item.id !== id),
      },
      `Menghapus ${record.full_name || record.title}`,
    );
  render();
  toast("Data berhasil dihapus.");
  return true;
}

function shell() {
  return `<div class="sidebar-overlay" data-action="close-menu"></div><aside class="sidebar" aria-label="Navigasi utama"><a href="#dashboard" class="brand" data-nav="dashboard" aria-label="Torray Student, Overview"><span class="brand-mark">t<span>.</span></span><span>Torray<span class="brand-sub">STUDENT WORKSPACE</span></span></a><p class="nav-label">WORKSPACE</p><nav>${[
    ["dashboard", "grid", "Overview"],
    ["students", "users", "Data mahasiswa"],
    ["tasks", "tasks", "Tugas & rencana"],
    ["departments", "book", "Program studi"],
  ]
    .map(
      ([key, glyph, label]) =>
        `<button class="nav-item ${view === key ? "active" : ""}" data-nav="${key}" ${view === key ? 'aria-current="page"' : ""}>${icon(glyph)}<span>${label}</span>${key === "tasks" && workspace.tasks.filter((task) => task.status !== "Selesai").length ? `<span class="nav-count">${workspace.tasks.filter((task) => task.status !== "Selesai").length}</span>` : ""}</button>`,
    )
    .join(
      "",
    )}</nav><div class="sidebar-bottom"><div class="growth-card"><div class="growth-art"><span></span><span></span><span></span>${icon("sparkle")}</div><h3>Sedikit setiap hari.<br>Besar suatu hari nanti.</h3><p>Mulai dari satu tugas kecil.</p><button data-action="add-task">Buat rencana ${icon("arrow")}</button></div><button class="nav-item ${view === "settings" ? "active" : ""}" data-nav="settings" ${view === "settings" ? 'aria-current="page"' : ""}>${icon("settings")}<span>Pengaturan</span></button><button class="sidebar-account" data-action="profile"><span class="avatar purple">${esc(initials(accountName()))}</span><span><strong>${esc(accountName())}</strong><small>${mode === "local" ? "Workspace lokal" : "Akun cloud"}</small></span>${icon("down")}</button></div></aside><div class="main-shell"><header class="topbar"><div class="breadcrumb"><button class="icon-button mobile-menu" data-action="menu" aria-label="Buka navigasi">${icon("menu")}</button><span>Workspace</span>${icon("right")}<strong>${labels[view]}</strong></div><div class="topbar-actions"><button class="search-trigger" data-action="search" aria-label="Cari mahasiswa dan tugas">${icon("search")}<span>Cari di workspace...</span><kbd>⌘ K</kbd></button><button class="icon-button activity-trigger" data-action="activity" aria-label="Lihat tenggat dan aktivitas">${icon("bell")}${workspace.tasks.some((task) => ["today", "overdue"].includes(getTaskTiming(task))) ? "<i></i>" : ""}</button><button class="avatar purple top-avatar" data-action="profile" aria-label="Edit profil">${esc(initials(accountName()))}</button></div></header><main id="main" tabindex="-1"><div class="page-heading"><div><p class="eyebrow">${view === "dashboard" ? "MAKE ROOM FOR WHAT MATTERS" : "YOUR ACADEMIC WORKSPACE"}</p><h1>${view === "dashboard" ? `Halo, ${esc(shortName())}<span class="heading-dot">.</span>` : labels[view]}</h1><p>${{ dashboard: "Tertata hari ini. Selangkah lebih dekat besok.", students: "Kenali, kelola, dan jaga data mahasiswa dalam satu tempat.", tasks: "Ubah rencana besar menjadi langkah kecil yang selesai.", departments: "Gambaran yang jelas untuk setiap program studi.", settings: "Atur ruang belajarmu agar terasa seperti milikmu." }[view]}</p></div><div class="page-heading-action">${view === "dashboard" ? `<span class="today-date">${icon("calendar")}${new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "long", year: "numeric" }).format(new Date())}</span>` : view === "students" ? `<button class="button primary" data-action="add-student">${icon("plus")}Tambah mahasiswa</button>` : view === "tasks" ? `<button class="button primary" data-action="add-task">${icon("plus")}Tugas baru</button>` : ""}</div></div>${storageError ? `<div class="error-banner" role="alert">${icon("info")}<span>${esc(storageError)}</span><button class="text-button" data-action="${mode === "cloud" ? "retry" : "settings"}">${mode === "cloud" ? "Coba lagi" : "Pengaturan"}</button></div>` : ""}${mode === "local" ? `<div class="local-note">${icon("device")}<span>Mode lokal <span class="note-separator">·</span> Data tersimpan di browser ini. Contoh awal sepenuhnya fiktif.</span><button class="text-button" data-action="auth">${icon("cloud")}Hubungkan akun</button></div>` : `<div class="local-note cloud-note">${icon("cloud")}<span>Tersambung ke akun ${esc(user?.email)}.</span><button class="text-button" data-action="signout">Keluar</button></div>`}<div id="view">${loading ? '<div class="loading-state"><span class="spinner"></span><h2>Memuat workspace…</h2><p>Menyiapkan mahasiswa dan rencana akademikmu.</p></div>' : page()}</div><footer class="footer"><span>Torray Student <i>·</i> Ruang untuk bertumbuh.</span><span><i class="status-dot"></i>${mode === "local" ? "Tersimpan di perangkat ini" : "Workspace cloud pribadi"}</span></footer></main></div>`;
}
function render() {
  $("#app").innerHTML = shell();
  document.title = `${labels[view]} — Torray Student`;
  bindViewEvents();
}
function page() {
  return view === "dashboard"
    ? dashboard()
    : view === "students"
      ? studentPage()
      : view === "tasks"
        ? tasksPage()
        : view === "departments"
          ? departmentsPage()
          : settingsPage();
}
function dashboard() {
  const open = sortTasks(
    workspace.tasks.filter((task) => task.status !== "Selesai"),
  );
  const completed = workspace.tasks.filter(
    (task) => task.status === "Selesai",
  ).length;
  const progress = workspace.tasks.length
    ? Math.round((completed / workspace.tasks.length) * 100)
    : 0;
  return `<section class="hero"><div class="hero-copy"><span class="hero-label">${icon("sparkle")} YOUR NEXT CHAPTER STARTS HERE</span><h2>Satu ruang.<br><span>Banyak kemungkinan.</span></h2><p>Mahasiswa, tugas, dan rencana akademik.<br>Semua lebih mudah saat tertata.</p><button class="button dark" data-action="add-task">Rencanakan harimu ${icon("arrow")}</button></div><div class="hero-art" aria-hidden="true"><div class="orbit orbit-one"></div><div class="orbit orbit-two"></div><span class="art-spark spark-one">${icon("sparkle")}</span><span class="art-spark spark-two">${icon("sparkle")}</span><div class="book-back"></div><div class="book-front"><span>SMALL STEPS.</span><strong>BIG<br>IDEAS<span>${icon("sparkle")}</span></strong><i>YOUR ACADEMIC JOURNEY</i></div><div class="floating-note"><span class="note-check">${icon("check")}</span><div><strong>Satu langkah lagi.</strong><span>Kamu bisa melakukannya.</span></div></div><div class="art-pill">LEARN. PLAN. GROW.</div></div></section><section class="stats-grid" aria-label="Ringkasan workspace">${[
    [
      "users",
      "Total mahasiswa",
      workspace.students.length,
      "Dalam direktori pribadi",
      "purple",
    ],
    [
      "book",
      "Mahasiswa aktif",
      workspace.students.filter((student) => student.status === "Aktif").length,
      `${new Set(workspace.students.map((student) => student.department)).size} program studi terisi`,
      "blue",
    ],
    [
      "clock",
      "Tugas berjalan",
      open.length,
      `${open.filter((task) => getTaskTiming(task) === "today").length} jatuh tempo hari ini`,
      "amber",
    ],
    [
      "circleCheck",
      "Tugas selesai",
      completed,
      `${progress}% dari seluruh rencana`,
      "green",
    ],
  ]
    .map(
      ([glyph, label, count, caption, color]) =>
        `<article class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon ${color}">${icon(glyph)}</span></div><strong>${formatCount(count)}</strong><p>${caption}</p></article>`,
    )
    .join(
      "",
    )}</section><div class="dashboard-columns"><section class="panel deadlines"><div class="panel-heading"><div><span class="eyebrow">ONE THING AT A TIME</span><h2>Fokus berikutnya <span class="count-bubble">${open.length}</span></h2></div><button class="text-button" data-nav="tasks">Lihat semua ${icon("arrow")}</button></div>${
    open.length
      ? `<div class="focus-list">${open
          .slice(0, 3)
          .map((task, index) => taskRow(task, index))
          .join("")}</div>`
      : emptyState(
          "circleCheck",
          "Rencana sudah beres.",
          "Tambahkan langkah berikutnya saat kamu siap.",
          "Buat tugas",
          "add-task",
        )
  }<button class="add-dashed" data-action="add-task">${icon("plus")} Tambahkan rencana baru</button></section><section class="panel calendar-panel"><div class="panel-heading"><h2>Kalender belajar</h2><span class="calendar-mini-icon">${icon("calendar")}</span></div>${calendar()}<div class="calendar-legend"><span><i></i>Tenggat tugas</span><button class="text-button" data-action="today-tasks">Hari ini ${icon("arrow")}</button></div></section></div><section class="panel recent-panel"><div class="panel-heading"><div><span class="eyebrow">YOUR PEOPLE, IN ONE PLACE</span><h2>Mahasiswa terbaru</h2></div><button class="text-button" data-nav="students">Buka direktori ${icon("arrow")}</button></div>${studentTable(workspace.students.slice(0, 4), true)}</section><section class="bottom-note"><span>${icon("sparkle")}</span><p>Setiap progres dimulai dari rencana yang sederhana.</p><button class="text-button" data-action="profile">Lengkapi profilmu ${icon("arrow")}</button></section>`;
}
function taskRow(task, index = 0) {
  const timing = getTaskTiming(task);
  return `<article class="focus-row"><button class="task-check ${task.status === "Selesai" ? "checked" : ""}" data-action="toggle-task" data-id="${esc(task.id)}" aria-label="${task.status === "Selesai" ? "Tandai belum selesai" : "Selesaikan tugas"}: ${esc(task.title)}">${task.status === "Selesai" ? icon("check") : ""}</button><button class="focus-copy" data-action="edit-task" data-id="${esc(task.id)}"><span class="course-label course-${index % 3}">${esc(task.course_name || "Rencana pribadi")}</span><strong>${esc(task.title)}</strong><span class="task-meta">${icon("calendar")}<span class="${timing === "overdue" ? "text-red" : timing === "today" ? "text-amber" : ""}">${timing === "today" ? "Hari ini" : timing === "overdue" ? `Terlewat · ${shortDate(task.due_date)}` : shortDate(task.due_date)}</span>${task.is_demo ? '<span class="demo-label">Contoh</span>' : ""}</span></button>${statusBadge(task.status)}<button class="icon-button" data-action="edit-task" data-id="${esc(task.id)}" aria-label="Edit tugas ${esc(task.title)}">${icon("right")}</button></article>`;
}
function calendar() {
  const year = calendarMonth.getFullYear(),
    month = calendarMonth.getMonth();
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  return `<div class="calendar-month"><strong>${new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(calendarMonth)}</strong><div><button class="icon-button small" data-action="prev-month" aria-label="Bulan sebelumnya">${icon("left")}</button><button class="icon-button small" data-action="next-month" aria-label="Bulan berikutnya">${icon("right")}</button></div></div><div class="calendar-grid">${["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map((day) => `<span class="day-label">${day}</span>`).join("")}${Array.from({ length: offset }, () => "<span></span>").join("")}${Array.from(
    { length: days },
    (_, index) => {
      const date = localDate(new Date(year, month, index + 1));
      const count = workspace.tasks.filter(
        (task) => task.due_date === date && task.status !== "Selesai",
      ).length;
      return `<button class="calendar-day ${date === localDate() ? "today" : ""} ${count ? "has-task" : ""}" data-action="date-tasks" data-date="${date}" aria-label="${shortDate(date, { day: "numeric", month: "long", year: "numeric" })}, ${count} tugas belum selesai">${index + 1}${count ? "<i></i>" : ""}</button>`;
    },
  ).join("")}</div>`;
}
function emptyState(glyph, title, description, label = "", action = "") {
  return `<div class="empty-state"><span>${icon(glyph)}</span><h3>${esc(title)}</h3><p>${esc(description)}</p>${label ? `<button class="button secondary" data-action="${action}">${esc(label)}</button>` : ""}</div>`;
}
function studentTable(rows, compact = false) {
  if (!rows.length)
    return emptyState(
      "users",
      query || departmentFilter !== "Semua" || studentStatus !== "Semua"
        ? "Tidak ada hasil yang cocok."
        : "Direktorimu masih kosong.",
      "Tambahkan mahasiswa atau sesuaikan filter pencarian.",
      "Tambah mahasiswa",
      "add-student",
    );
  return `<div class="table-scroll" role="region" aria-label="Daftar mahasiswa" tabindex="0"><table><thead><tr><th>Nama mahasiswa</th><th>NIM</th><th>Program studi</th><th>Status</th><th class="action-column"><span class="sr-only">Tindakan</span></th></tr></thead><tbody>${rows.map((student, index) => `<tr><td><div class="person-cell"><span class="avatar ${["purple", "peach", "blue", "green"][index % 4]}">${esc(initials(student.full_name))}</span><div><strong>${esc(student.full_name)}</strong><small>${esc(student.email || "Email belum diisi")}</small></div></div></td><td class="nim-cell">${esc(student.nim)}</td><td><span class="department-label">${esc(student.department)}</span></td><td>${statusBadge(student.status)}</td><td><div class="row-actions"><button class="icon-button small" data-action="edit-student" data-id="${esc(student.id)}" aria-label="Edit ${esc(student.full_name)}">${icon("edit")}</button>${compact ? "" : `<button class="icon-button small delete-action" data-action="delete-student" data-id="${esc(student.id)}" aria-label="Hapus ${esc(student.full_name)}">${icon("trash")}</button>`}</div></td></tr>`).join("")}</tbody></table></div>`;
}
function studentPage() {
  const rows = filterStudents(
    workspace.students,
    query,
    departmentFilter,
    studentStatus,
  );
  return `<section class="panel directory-panel"><div class="panel-heading"><div><h2>Direktori mahasiswa <span class="count-bubble">${workspace.students.length}</span></h2><p>Data milik workspace ini.</p></div><div class="button-group"><button class="button secondary" data-action="import">${icon("upload")}Impor CSV</button><button class="button secondary" data-action="export-students">${icon("download")}Ekspor CSV</button></div></div><div class="directory-controls"><label class="search-field">${icon("search")}<input type="search" id="studentSearch" aria-label="Cari mahasiswa" placeholder="Cari nama, NIM, atau email..." value="${esc(query)}"></label><label class="select-field"><span class="sr-only">Filter program studi</span><select id="departmentFilter">${["Semua", ...DEPARTMENTS].map((department) => `<option value="${department}" ${department === departmentFilter ? "selected" : ""}>${department === "Semua" ? "Semua program studi" : department}</option>`).join("")}</select></label><label class="select-field"><span class="sr-only">Filter status mahasiswa</span><select id="studentStatus">${["Semua", ...STUDENT_STATUSES].map((status) => `<option ${status === studentStatus ? "selected" : ""}>${status === "Semua" ? "Semua status" : status}</option>`).join("")}</select></label></div><div id="studentResults">${studentTable(rows)}</div><div class="table-footer"><span id="resultCount">Menampilkan ${rows.length} dari ${workspace.students.length} mahasiswa</span><button class="text-button" data-action="reset-student-filters">Reset filter</button></div></section><div class="info-strip">${icon("info")}<p>Impor menerima hingga 500 baris. Periksa data melalui pratinjau sebelum disimpan.</p><button class="text-button" data-action="csv-template">Unduh template ${icon("download")}</button></div>`;
}
function filteredTasks() {
  return sortTasks(
    workspace.tasks.filter(
      (task) =>
        (taskFilter === "Semua" ||
          (taskFilter === "Terlambat" && getTaskTiming(task) === "overdue") ||
          task.status === taskFilter) &&
        (!taskDateFilter || task.due_date === taskDateFilter) &&
        [task.title, task.course_name, task.description]
          .join(" ")
          .toLowerCase()
          .includes(taskQuery.trim().toLowerCase()),
    ),
  );
}
function tasksPage() {
  const completed = workspace.tasks.filter(
    (task) => task.status === "Selesai",
  ).length;
  const percent = workspace.tasks.length
    ? Math.round((completed / workspace.tasks.length) * 100)
    : 0;
  return `<section class="task-progress-banner"><div class="progress-ring" style="--progress:${percent}%"><span>${percent}<small>%</small></span></div><div><p class="eyebrow">KECIL LANGKAHNYA, NYATA PROGRESNYA</p><h2>${completed} dari ${workspace.tasks.length} rencana selesai.</h2><p>${completed ? "Pertahankan ritmemu. Satu tugas selesai selalu berarti." : "Pilih satu tugas dan mulai dari sana."}</p></div>${icon("sparkle")}</section><section class="panel task-directory"><div class="tasks-toolbar"><div class="task-tabs" role="group" aria-label="Filter status tugas">${[
    ["Semua", "Semua"],
    ["Belum dikerjakan", "Belum mulai"],
    ["Sedang dikerjakan", "Dikerjakan"],
    ["Selesai", "Selesai"],
    ["Terlambat", "Terlambat"],
  ]
    .map(
      ([value, label]) =>
        `<button class="task-tab ${taskFilter === value ? "active" : ""}" data-action="filter-tasks" data-filter="${value}" aria-pressed="${taskFilter === value}">${label}</button>`,
    )
    .join(
      "",
    )}</div><label class="search-field compact">${icon("search")}<input id="taskSearch" type="search" aria-label="Cari tugas" placeholder="Cari tugas..." value="${esc(taskQuery)}"></label></div>${taskDateFilter ? `<div class="date-filter">${icon("calendar")}Tenggat ${shortDate(taskDateFilter, { day: "numeric", month: "long", year: "numeric" })}<button class="text-button" data-action="clear-date-filter">Hapus filter ${icon("close")}</button></div>` : ""}<div id="taskResults">${taskCards(filteredTasks())}</div></section>`;
}
function taskCards(tasks) {
  if (!tasks.length)
    return emptyState(
      "tasks",
      "Ruang untuk rencana baru.",
      "Belum ada tugas yang cocok dengan filter ini.",
      "Tambah tugas",
      "add-task",
    );
  return `<div class="task-card-grid">${tasks.map((task, index) => `<article class="task-card ${task.status === "Selesai" ? "completed" : ""}"><div class="task-card-top"><span class="course-label course-${index % 3}">${esc(task.course_name || "Rencana pribadi")}</span><button class="task-check ${task.status === "Selesai" ? "checked" : ""}" data-action="toggle-task" data-id="${esc(task.id)}" aria-label="${task.status === "Selesai" ? "Tandai belum selesai" : "Selesaikan tugas"}: ${esc(task.title)}">${task.status === "Selesai" ? icon("check") : ""}</button></div><h3><button data-action="edit-task" data-id="${esc(task.id)}">${esc(task.title)}</button></h3><p class="task-description">${esc(task.description || "Belum ada catatan. Tambahkan detail untuk membuat rencana lebih jelas.")}</p><div class="task-card-meta"><span class="${getTaskTiming(task) === "overdue" ? "text-red" : ""}">${icon("calendar")}${getTaskTiming(task) === "today" ? "Hari ini" : shortDate(task.due_date)}${getTaskTiming(task) === "overdue" ? " · Terlewat" : ""}</span>${task.is_demo ? '<span class="demo-label">Contoh</span>' : ""}</div><div class="task-card-bottom">${statusBadge(task.status)}<div class="row-actions"><button class="icon-button small" data-action="edit-task" data-id="${esc(task.id)}" aria-label="Edit ${esc(task.title)}">${icon("edit")}</button><button class="icon-button small delete-action" data-action="delete-task" data-id="${esc(task.id)}" aria-label="Hapus ${esc(task.title)}">${icon("trash")}</button></div></div></article>`).join("")}</div>`;
}
function departmentsPage() {
  const total = workspace.students.length;
  return `<div class="department-summary"><span>${icon("book")}</span><div><strong>${DEPARTMENTS.length} program studi</strong><p>${total} mahasiswa, beragam arah untuk berkembang.</p></div></div><div class="department-grid">${DEPARTMENTS.map(
    (department, index) => {
      const students = workspace.students.filter(
        (student) => student.department === department,
      );
      const percent = total ? Math.round((students.length / total) * 100) : 0;
      return `<article class="department-card"><div class="department-card-top"><span class="department-symbol color-${index % 3}">${icon(["book", "grid", "chart"][index % 3])}</span><span class="eyebrow">PROGRAM 0${index + 1}</span></div><h2>${department}</h2><div class="department-count"><strong>${formatCount(students.length)}</strong><span>mahasiswa</span></div><div class="mini-progress"><span style="width:${percent}%"></span></div><div class="department-detail"><span>${students.filter((student) => student.status === "Aktif").length} aktif</span><span>${percent}% dari direktori</span></div><button class="text-button" data-action="department-students" data-department="${department}">Lihat mahasiswa ${icon("arrow")}</button></article>`;
    },
  ).join("")}</div>`;
}
function settingsPage() {
  return `<div class="settings-grid"><section class="panel settings-card"><span class="settings-symbol purple">${icon("users")}</span><h2>Profil workspace</h2><p>Nama, identitas, dan program studi yang muncul di ruang belajarmu.</p><dl><div><dt>Nama</dt><dd>${esc(workspace.profile.full_name || "Belum diisi")}</dd></div><div><dt>NIM</dt><dd>${esc(workspace.profile.nim || "Belum diisi")}</dd></div><div><dt>Program studi</dt><dd>${esc(workspace.profile.study_program || "Belum diisi")}</dd></div><div><dt>Email</dt><dd>${esc(workspace.profile.email || "Belum diisi")}</dd></div></dl><button class="button secondary" data-action="profile">${icon("edit")}Edit profil</button></section><section class="panel settings-card"><span class="settings-symbol blue">${icon(mode === "local" ? "device" : "cloud")}</span><h2>${mode === "local" ? "Tersimpan di browser" : "Tersambung ke cloud"}</h2><p>${mode === "local" ? "Data lokal tetap tersedia setelah halaman dimuat ulang pada browser dan perangkat yang sama. Simpan cadangan sebelum menghapus data browser." : `Kamu masuk sebagai ${esc(user?.email)}. Data cloud mengikuti izin akses akun pada Supabase.`}</p><div class="storage-details"><span>${icon("check")}Mahasiswa dan tugas dapat dikelola</span><span>${icon("check")}${mode === "local" ? "Tidak memerlukan akun" : "Terhubung dengan akun Supabase"}</span><span>${icon("info")}${mode === "local" ? "Data lokal tidak otomatis dipindah ke cloud" : "Data lokal disimpan terpisah dari akun cloud"}</span></div><div class="button-group">${mode === "local" ? `<button class="button primary" data-action="auth">${icon("cloud")}Masuk ke cloud</button>` : '<button class="button secondary" data-action="signout">Keluar dari akun</button>'}</div></section><section class="panel settings-card"><span class="settings-symbol green">${icon("download")}</span><h2>Cadangan data</h2><p>Simpan seluruh mahasiswa, tugas, dan profil dalam format JSON. CSV tersedia khusus untuk direktori mahasiswa.</p><div class="button-group"><button class="button secondary" data-action="backup">${icon("download")}Ekspor JSON</button><button class="button secondary" data-action="export-all">Ekspor CSV</button>${mode === "local" ? '<button class="button secondary" data-action="restore">Pulihkan JSON</button>' : ""}</div><p class="settings-hint">Cadangan JSON dapat dipulihkan ke workspace lokal dengan pratinjau dan konfirmasi. Pemulihan akan mengganti seluruh data lokal, tanpa mengubah data cloud.</p></section><section class="panel settings-card"><span class="settings-symbol peach">${icon("sparkle")}</span><h2>Mulai dengan caramu</h2><p>${mode === "local" ? "Gunakan contoh fiktif untuk eksplorasi, atau mulai dengan workspace kosong. Tindakan ini mengganti data lokal saat ini." : "Contoh fiktif tersedia di mode lokal. Keluar dari akun untuk membuka workspace lokal tanpa mengubah data cloud."}</p>${mode === "local" ? '<div class="button-group"><button class="button secondary" data-action="reset-demo">Muat contoh</button><button class="button secondary text-red" data-action="clear-local">Kosongkan workspace</button></div>' : ""}</section></div>`;
}

function bindViewEvents() {
  $("#studentSearch")?.addEventListener("input", (event) => {
    query = event.target.value;
    updateStudentResults();
  });
  $("#departmentFilter")?.addEventListener("change", (event) => {
    departmentFilter = event.target.value;
    updateStudentResults();
  });
  $("#studentStatus")?.addEventListener("change", (event) => {
    studentStatus =
      event.target.value === "Semua status" ? "Semua" : event.target.value;
    updateStudentResults();
  });
  $("#taskSearch")?.addEventListener("input", (event) => {
    taskQuery = event.target.value;
    $("#taskResults").innerHTML = taskCards(filteredTasks());
  });
}
function updateStudentResults() {
  const rows = filterStudents(
    workspace.students,
    query,
    departmentFilter,
    studentStatus,
  );
  $("#studentResults").innerHTML = studentTable(rows);
  $("#resultCount").textContent =
    `Menampilkan ${rows.length} dari ${workspace.students.length} mahasiswa`;
}
function options(list, selected) {
  return list
    .map(
      (value) =>
        `<option ${selected === value ? "selected" : ""}>${value}</option>`,
    )
    .join("");
}
function formHeader(eyebrow, title, description) {
  return `<p class="eyebrow">${eyebrow}</p><h2 id="dialogTitle">${title}</h2><p class="dialog-description">${description}</p>`;
}
function formActions(label = "Simpan perubahan") {
  return `<p class="form-error" role="alert"></p><div class="form-actions"><button type="button" class="button secondary" data-action="close-dialog">Batal</button><button type="submit" class="button primary">${label} ${icon("check")}</button></div>`;
}
function studentForm(id = "") {
  const student = workspace.students.find((item) => item.id === id) || {};
  showDialog(
    `${formHeader("STUDENT DIRECTORY", id ? "Edit mahasiswa" : "Kenalan baru di direktori.", "Detail yang rapi membantu kamu menemukan data lebih cepat.")}<form id="recordForm"><div class="form-row"><label>NIM <span>*</span><input name="nim" required minlength="3" maxlength="24" placeholder="Contoh: 20260001" value="${esc(student.nim || "")}"></label><label>Nama lengkap <span>*</span><input name="full_name" required minlength="2" maxlength="100" placeholder="Nama mahasiswa" value="${esc(student.full_name || "")}"></label></div><label>Program studi <span>*</span><select name="department" required>${options(DEPARTMENTS, student.department)}</select></label><label>Email <small>opsional</small><input name="email" type="email" maxlength="120" placeholder="nama@email.com" value="${esc(student.email || "")}"></label><label>Status<select name="status">${options(STUDENT_STATUSES, student.status)}</select></label>${formActions(id ? "Simpan perubahan" : "Tambah mahasiswa")}</form>`,
  );
  $("#recordForm").onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const { data, error } = validateStudent(
      Object.fromEntries(new FormData(form)),
      workspace.students,
      id,
    );
    if (error) {
      form.querySelector(".form-error").textContent = error;
      return;
    }
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const saved = await mutate("students", data, id);
      if (!saved) return;
      closeDialog();
      toast(
        id
          ? "Data mahasiswa diperbarui."
          : "Mahasiswa ditambahkan ke direktori.",
      );
    } catch (failure) {
      form.querySelector(".form-error").textContent = failure.message;
      button.disabled = false;
    }
  };
}
function taskForm(id = "") {
  const task = workspace.tasks.find((item) => item.id === id) || {};
  showDialog(
    `${formHeader("ACADEMIC PLANNER", id ? "Rapikan rencanamu." : "Satu langkah berikutnya.", "Catat apa yang ingin kamu kerjakan. Mulai dari yang sederhana.")}<form id="taskForm"><label>Judul tugas <span>*</span><input name="title" required minlength="3" maxlength="120" placeholder="Apa yang ingin kamu selesaikan?" value="${esc(task.title || "")}"></label><label>Mata kuliah <small>opsional</small><input name="course_name" maxlength="100" placeholder="Contoh: Pemrograman Web" value="${esc(task.course_name || "")}"></label><div class="form-row"><label>Tenggat <small>opsional</small><input name="due_date" type="date" value="${esc(task.due_date || "")}"></label><label>Status<select name="status">${options(TASK_STATUSES, task.status)}</select></label></div><label>Catatan <small>opsional</small><textarea name="description" rows="4" maxlength="2000" placeholder="Detail, langkah kecil, atau hal yang perlu diingat...">${esc(task.description || "")}</textarea></label><p class="field-hint">Tenggat ditampilkan di kalender dan pengingat dalam aplikasi. Tidak ada notifikasi latar belakang.</p>${formActions(id ? "Simpan perubahan" : "Tambah tugas")}</form>`,
  );
  $("#taskForm").onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const { data, error } = validateTask(
      Object.fromEntries(new FormData(form)),
    );
    if (error) {
      form.querySelector(".form-error").textContent = error;
      return;
    }
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const saved = await mutate(
        "tasks",
        { ...data, is_demo: task.is_demo || false },
        id,
      );
      if (!saved) return;
      closeDialog();
      toast(id ? "Rencana diperbarui." : "Satu rencana baru. Kamu bisa!");
    } catch (failure) {
      form.querySelector(".form-error").textContent = failure.message;
      button.disabled = false;
    }
  };
}
function profileForm() {
  const profile = workspace.profile;
  showDialog(
    `${formHeader("MAKE IT YOURS", "Ruang ini milikmu.", "Informasi profil digunakan untuk menyapa dan mengenali workspace.")}<form id="profileForm"><label>Nama panggilan atau lengkap <span>*</span><input name="full_name" required minlength="2" maxlength="100" value="${esc(profile.full_name || "")}" placeholder="Bagaimana kami menyapamu?"></label><label>NIM <small>opsional</small><input name="nim" maxlength="24" value="${esc(profile.nim || "")}" placeholder="Nomor induk mahasiswa"></label><label>Program studi<select name="study_program"><option value="">Belum ditentukan</option>${options(DEPARTMENTS, profile.study_program)}</select></label><label>Email <small>opsional</small><input name="email" type="email" maxlength="120" value="${esc(profile.email || "")}" placeholder="nama@email.com"></label>${formActions()}</form>`,
  );
  $("#profileForm").onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget,
      data = Object.fromEntries(new FormData(form));
    Object.keys(data).forEach((key) => (data[key] = data[key].trim()));
    if (data.full_name.length < 2) {
      form.querySelector(".form-error").textContent =
        "Nama minimal 2 karakter.";
      return;
    }
    form.querySelector('[type="submit"]').disabled = true;
    try {
      if (mode === "cloud") {
        const revision = sessionRevision,
          accountId = user.id;
        const result = await supabase
          .from("student_profiles")
          .upsert({ ...data, user_id: accountId }, { onConflict: "user_id" })
          .select("user_id")
          .single();
        if (!sameSession(revision, accountId)) return;
        if (result.error || result.data?.user_id !== accountId)
          throw new Error(
            "Profil cloud belum tersimpan. Periksa skema student_profiles dan koneksi.",
          );
        workspace.profile = data;
      } else
        saveLocal(
          { ...workspace, profile: data },
          "Memperbarui profil workspace",
        );
      closeDialog();
      render();
      toast("Profil diperbarui. Senang mengenalmu!");
    } catch (failure) {
      form.querySelector(".form-error").textContent = failure.message;
      form.querySelector('[type="submit"]').disabled = false;
    }
  };
}
function importDialog() {
  importPreview = null;
  showDialog(
    `${formHeader("BRING YOUR PEOPLE", "Impor direktori mahasiswa.", "Pilih CSV, tinjau hasil validasi, lalu simpan semua baris yang valid.")}<label class="upload-zone">${icon("upload")}<strong>Pilih file CSV</strong><span>Maksimal 1 MB · 500 mahasiswa</span><input type="file" id="csvFile" accept=".csv,text/csv"></label><button class="text-button" data-action="csv-template">Unduh template CSV ${icon("download")}</button><div id="importPreview" aria-live="polite"></div><p class="form-error" role="alert"></p><div class="form-actions"><button class="button secondary" data-action="close-dialog">Batal</button><button class="button primary" id="confirmImport" disabled>Impor mahasiswa</button></div>`,
    "wide-dialog",
  );
  $("#csvFile").onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    $("#confirmImport").disabled = true;
    $("#appDialog .form-error").textContent = "";
    importPreview = null;
    try {
      if (file.size > 1_000_000) throw new Error("Ukuran CSV maksimal 1 MB.");
      importPreview = prepareImport(await file.text(), workspace.students);
      $("#importPreview").innerHTML =
        `<div class="import-summary"><span><strong>${importPreview.valid.length}</strong> baris valid</span><span class="${importPreview.errors.length ? "text-red" : ""}"><strong>${importPreview.errors.length}</strong> perlu diperbaiki</span></div>${
          importPreview.errors.length
            ? `<div class="import-errors"><strong>Perbaiki seluruh kesalahan sebelum impor.</strong><ul>${importPreview.errors
                .slice(0, 8)
                .map(
                  (error) =>
                    `<li>Baris ${error.row}: ${esc(error.message)}</li>`,
                )
                .join(
                  "",
                )}</ul>${importPreview.errors.length > 8 ? `<p>Dan ${importPreview.errors.length - 8} kesalahan lainnya.</p>` : ""}</div>`
            : `<div class="import-rows">${importPreview.valid
                .slice(0, 5)
                .map(
                  (student) =>
                    `<div><strong>${esc(student.full_name)}</strong><span>${esc(student.nim)} · ${esc(student.department)}</span></div>`,
                )
                .join(
                  "",
                )}${importPreview.valid.length > 5 ? `<p>Dan ${importPreview.valid.length - 5} mahasiswa lainnya.</p>` : ""}</div>`
        }`;
      $("#confirmImport").disabled =
        !importPreview.valid.length || !!importPreview.errors.length;
    } catch (error) {
      $("#appDialog .form-error").textContent = error.message;
      $("#importPreview").innerHTML = "";
    }
  };
  $("#confirmImport").onclick = async (event) => {
    if (!importPreview?.valid.length || importPreview.errors.length) return;
    event.currentTarget.disabled = true;
    const count = importPreview.valid.length;
    try {
      if (mode === "cloud") {
        const revision = sessionRevision,
          accountId = user.id;
        const { data, error } = await supabase
          .from("student_records")
          .insert(
            importPreview.valid.map((student) => ({
              ...student,
              user_id: accountId,
            })),
          )
          .select("id");
        if (!sameSession(revision, accountId)) return;
        if (error || data?.length !== count)
          throw new Error(
            error?.code === "23505"
              ? "NIM duplikat terdeteksi di cloud. Muat ulang data lalu coba lagi."
              : "Impor ke cloud tidak dapat dikonfirmasi. Muat ulang data sebelum mencoba kembali.",
          );
        await loadCloud();
        if (!sameSession(revision, accountId)) return;
      } else {
        const added = importPreview.valid.map((student) => ({
          ...student,
          id: crypto.randomUUID(),
          created_at: new Date().toISOString(),
        }));
        saveLocal(
          { ...workspace, students: [...added, ...workspace.students] },
          `Mengimpor ${count} mahasiswa dari CSV`,
        );
      }
      closeDialog();
      render();
      toast(`${count} mahasiswa berhasil diimpor.`);
    } catch (error) {
      $("#appDialog .form-error").textContent = error.message;
      $("#confirmImport").disabled = false;
    }
  };
}
function searchDialog() {
  showDialog(
    `<h2 id="dialogTitle" class="sr-only">Cari di workspace</h2><label class="global-search-input">${icon("search")}<input id="globalSearch" type="search" placeholder="Cari mahasiswa atau tugas..." aria-label="Cari mahasiswa atau tugas" autofocus></label><div id="globalResults"><p class="search-hint">Ketik nama, NIM, mata kuliah, atau judul tugas.</p></div><div class="search-footer">Data workspace ${mode === "local" ? "lokal" : "cloud"} <span><kbd>esc</kbd> untuk menutup</span></div>`,
    "search-dialog",
  );
  $("#globalSearch").oninput = (event) => {
    const value = event.target.value.trim().toLowerCase();
    if (!value) {
      $("#globalResults").innerHTML =
        '<p class="search-hint">Ketik nama, NIM, mata kuliah, atau judul tugas.</p>';
      return;
    }
    const students = filterStudents(workspace.students, value).slice(0, 5),
      tasks = workspace.tasks
        .filter((task) =>
          [task.title, task.course_name]
            .join(" ")
            .toLowerCase()
            .includes(value),
        )
        .slice(0, 5);
    $("#globalResults").innerHTML =
      `${students.length ? '<p class="eyebrow">MAHASISWA</p>' : ""}${students.map((student) => `<button class="search-result" data-action="search-student" data-id="${esc(student.id)}"><span class="avatar purple">${esc(initials(student.full_name))}</span><span><strong>${esc(student.full_name)}</strong><small>${esc(student.nim)} · ${esc(student.department)}</small></span>${icon("arrow")}</button>`).join("")}${tasks.length ? '<p class="eyebrow">TUGAS</p>' : ""}${tasks.map((task) => `<button class="search-result" data-action="search-task" data-id="${esc(task.id)}"><span class="avatar blue">${icon("tasks")}</span><span><strong>${esc(task.title)}</strong><small>${esc(task.course_name || "Rencana pribadi")}</small></span>${icon("arrow")}</button>`).join("")}${!students.length && !tasks.length ? '<p class="search-hint">Belum ada hasil. Coba kata kunci lain.</p>' : ""}`;
  };
}
function activityDialog() {
  const due = sortTasks(
    workspace.tasks.filter((task) =>
      ["today", "overdue"].includes(getTaskTiming(task)),
    ),
  );
  showDialog(
    `${formHeader("A LITTLE NUDGE", "Yang perlu perhatianmu.", "Pengingat dalam aplikasi, agar rencana tidak terlewat.")}<div class="activity-section"><h3>Tenggat dekat <span class="count-bubble">${due.length}</span></h3>${due.length ? due.map((task) => `<button class="activity-item" data-action="search-task" data-id="${esc(task.id)}"><span class="avatar ${getTaskTiming(task) === "overdue" ? "peach" : "purple"}">${icon("clock")}</span><span><strong>${esc(task.title)}</strong><small>${getTaskTiming(task) === "overdue" ? "Terlambat · " : "Hari ini · "}${shortDate(task.due_date)}</small></span>${icon("right")}</button>`).join("") : '<p class="settings-hint">Tidak ada tugas yang jatuh tempo hari ini atau terlambat.</p>'}</div><div class="activity-section"><h3>Aktivitas lokal terbaru</h3>${
      mode === "cloud"
        ? '<p class="settings-hint">Riwayat perubahan data cloud dicatat oleh database jika audit trigger telah dipasang. Panel ini menampilkan riwayat lokal saja.</p>'
        : workspace.activity.length
          ? workspace.activity
              .slice(0, 7)
              .map(
                (activity) =>
                  `<div class="activity-log"><i></i><span>${esc(activity.description)}<small>${new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(activity.created_at))}</small></span></div>`,
              )
              .join("")
          : '<p class="settings-hint">Perubahan yang kamu buat akan muncul di sini.</p>'
    }</div>`,
  );
}
function authDialog() {
  if (!cloudConfigured) {
    showDialog(
      `${formHeader("CLOUD WORKSPACE", "Cloud belum dikonfigurasi.", "Mode lokal tetap berfungsi penuh. Isi konfigurasi Supabase pada environment aplikasi untuk mengaktifkan akun cloud.")}<p class="settings-hint">Panduan konfigurasi tersedia di README repositori. Gunakan publishable key, bukan service-role key.</p><button class="button secondary" data-action="close-dialog">Kembali ke workspace</button>`,
    );
    return;
  }
  showDialog(
    `<span class="dialog-symbol purple">${icon("cloud")}</span>${formHeader("YOUR PRIVATE WORKSPACE", "Bawa rencanamu ke cloud.", "Masuk untuk mengakses data akunmu. Data lokal tetap terpisah dan tidak diunggah otomatis.")}<form id="authForm"><label>Email<input name="email" type="email" required autocomplete="email" placeholder="nama@email.com"></label><label>Password<input name="password" type="password" required minlength="8" autocomplete="current-password" placeholder="Minimal 8 karakter"></label><p class="form-error" role="alert"></p><p id="authNotice" class="auth-notice" role="status"></p><button class="button primary full-width" type="submit">Masuk ke workspace ${icon("arrow")}</button><button class="button secondary full-width" type="button" id="signup">Buat akun baru</button><button type="button" class="text-button centered" id="forgotPassword">Lupa password?</button></form><p class="field-hint">Akun baru mungkin memerlukan konfirmasi email. Data cloud hanya tersedia setelah berhasil masuk.</p>`,
  );
  const authForm = $("#authForm");
  const setBusy = (busy) =>
    authForm
      .querySelectorAll("button")
      .forEach((button) => (button.disabled = busy));
  const credentials = () => Object.fromEntries(new FormData(authForm));
  $("#authForm").onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const revision = sessionRevision;
    setBusy(true);
    try {
      const { data, error } =
        await supabase.auth.signInWithPassword(credentials());
      if (error) throw error;
      if (revision !== sessionRevision) return;
      activateCloudSession(data.user);
      closeDialog();
      await loadCloud();
      toast("Selamat datang di workspace cloud.");
    } catch {
      form.querySelector(".form-error").textContent =
        "Belum berhasil masuk. Periksa email, password, dan koneksi internet.";
      setBusy(false);
    }
  };
  $("#signup").onclick = async () => {
    if (!authForm.reportValidity()) return;
    const revision = sessionRevision;
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        ...credentials(),
        options: {
          emailRedirectTo: window.location.origin + window.location.pathname,
        },
      });
      if (error) throw error;
      if (revision !== sessionRevision) return;
      if (data.session) {
        activateCloudSession(data.user);
        closeDialog();
        await loadCloud();
        toast("Akun dibuat. Selamat datang!");
      } else {
        authForm.querySelector("#authNotice").textContent =
          "Jika alamat email dapat didaftarkan, tautan konfirmasi akan dikirim. Periksa inbox dan folder spam.";
        setBusy(false);
      }
    } catch {
      authForm.querySelector(".form-error").textContent =
        "Pendaftaran belum berhasil. Coba lagi atau gunakan email lain.";
      setBusy(false);
    }
  };
  $("#forgotPassword").onclick = async () => {
    const email = authForm.querySelector('[name="email"]');
    if (!email.reportValidity()) return;
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(
      email.value.trim(),
      { redirectTo: window.location.origin + window.location.pathname },
    );
    if (error)
      authForm.querySelector(".form-error").textContent =
        "Tautan belum dapat dikirim. Coba lagi nanti.";
    else
      authForm.querySelector("#authNotice").textContent =
        "Jika email terdaftar, tautan pengaturan ulang akan dikirim. Buka tautan pada perangkat ini.";
    setBusy(false);
  };
}
function returnToLocal() {
  sessionRevision++;
  closeDialog();
  mode = "local";
  user = null;
  storageError = "";
  loading = false;
  workspace = {
    version: 1,
    students: [],
    tasks: [],
    profile: {},
    activity: [],
  };
  try {
    workspace = readLocal();
  } catch (error) {
    storageError = error.message;
  }
  render();
}
function restoreDialog() {
  if (mode !== "local") return;
  let candidate = null;
  showDialog(
    `${formHeader("PICK UP WHERE YOU LEFT OFF", "Pulihkan ruang belajarmu.", "Pilih cadangan JSON Torray Student. Data akan divalidasi sebelum kamu mengonfirmasi penggantian workspace lokal.")}<label class="upload-zone">${icon("upload")}<strong>Pilih cadangan JSON</strong><span>Maksimal 5 MB · hanya workspace lokal</span><input type="file" id="backupFile" accept=".json,application/json"></label><div id="restorePreview" aria-live="polite"></div><p class="form-error" role="alert"></p><div class="form-actions"><button class="button secondary" data-action="close-dialog">Batal</button><button class="button primary" id="restoreConfirm" disabled>Tinjau pemulihan</button></div>`,
  );
  $("#backupFile").onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    candidate = null;
    $("#restoreConfirm").disabled = true;
    $("#appDialog .form-error").textContent = "";
    $("#restorePreview").innerHTML = "";
    try {
      if (file.size > 5_000_000)
        throw new Error("Ukuran cadangan maksimal 5 MB.");
      candidate = validateWorkspace(JSON.parse(await file.text()));
      $("#restorePreview").innerHTML =
        `<div class="import-summary"><span><strong>${candidate.students.length}</strong> mahasiswa</span><span><strong>${candidate.tasks.length}</strong> tugas</span></div><p class="settings-hint">Profil: ${esc(candidate.profile.full_name || "Belum diisi")}. Pemulihan akan mengganti ${workspace.students.length} mahasiswa dan ${workspace.tasks.length} tugas pada workspace lokal saat ini.</p>`;
      $("#restoreConfirm").disabled = false;
    } catch (error) {
      $("#appDialog .form-error").textContent =
        error instanceof SyntaxError
          ? "File JSON tidak dapat dibaca. Pilih cadangan Torray Student yang valid."
          : error.message;
    }
  };
  $("#restoreConfirm").onclick = () => {
    if (!candidate || mode !== "local") return;
    const next = candidate;
    confirmAction({
      title: "Ganti seluruh workspace lokal?",
      description: `Pulihkan ${next.students.length} mahasiswa, ${next.tasks.length} tugas, dan profil dari cadangan. Data lokal saat ini akan diganti. Ekspor cadangan terlebih dahulu jika masih dibutuhkan.`,
      label: "Pulihkan cadangan",
      action: () => {
        if (mode !== "local")
          throw new Error("Pemulihan hanya tersedia pada mode lokal.");
        writeLocal(next);
        workspace = next;
        storageError = "";
        render();
        toast("Workspace lokal berhasil dipulihkan.");
      },
    });
  };
}

function recoveryDialog() {
  showDialog(
    `${formHeader("ACCOUNT RECOVERY", "Buat password baru.", "Simpan password baru untuk kembali mengakses workspace.")}<form id="recoveryForm"><label>Password baru<input name="password" type="password" minlength="8" required autocomplete="new-password"></label><label>Ulangi password<input name="confirm" type="password" minlength="8" required autocomplete="new-password"></label>${formActions("Simpan password")}</form>`,
  );
  $("#recoveryForm").onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget,
      values = Object.fromEntries(new FormData(form));
    if (values.password !== values.confirm) {
      form.querySelector(".form-error").textContent =
        "Kedua password belum sama.";
      return;
    }
    form.querySelector('[type="submit"]').disabled = true;
    const { error } = await supabase.auth.updateUser({
      password: values.password,
    });
    if (error) {
      form.querySelector(".form-error").textContent =
        "Password belum berubah. Buka tautan pemulihan yang baru dan coba lagi.";
      form.querySelector('[type="submit"]').disabled = false;
    } else {
      closeDialog();
      toast("Password berhasil diperbarui.");
    }
  };
}

document.addEventListener("click", async (event) => {
  const nav = event.target.closest("[data-nav]");
  if (nav) {
    event.preventDefault();
    navTo(nav.dataset.nav);
    return;
  }
  const target = event.target.closest("[data-action]");
  if (!target || target.disabled) return;
  const action = target.dataset.action,
    id = target.dataset.id;
  try {
    switch (action) {
      case "close-dialog":
        closeDialog();
        break;
      case "menu":
        $("#app").classList.toggle("menu-open");
        break;
      case "close-menu":
        $("#app").classList.remove("menu-open");
        break;
      case "add-student":
        studentForm();
        break;
      case "edit-student":
        studentForm(id);
        break;
      case "add-task":
        taskForm();
        break;
      case "edit-task":
        taskForm(id);
        break;
      case "profile":
        profileForm();
        break;
      case "settings":
        navTo("settings");
        break;
      case "auth":
        authDialog();
        break;
      case "search":
        searchDialog();
        break;
      case "activity":
        activityDialog();
        break;
      case "search-student":
        closeDialog();
        navTo("students");
        studentForm(id);
        break;
      case "search-task":
        closeDialog();
        navTo("tasks");
        taskForm(id);
        break;
      case "delete-student":
      case "delete-task": {
        const collection = action === "delete-student" ? "students" : "tasks";
        const record = workspace[collection].find((item) => item.id === id);
        confirmAction({
          title:
            collection === "students"
              ? "Hapus mahasiswa ini?"
              : "Hapus rencana ini?",
          description: `“${record.full_name || record.title}” akan dihapus dari workspace. Tindakan ini tidak dapat dibatalkan.`,
          action: () => removeRecord(collection, id),
        });
        break;
      }
      case "toggle-task": {
        const task = workspace.tasks.find((item) => item.id === id);
        if (!task) break;
        target.disabled = true;
        const { id: recordId, created_at, ...record } = task;
        const saved = await mutate(
          "tasks",
          {
            ...record,
            status: task.status === "Selesai" ? "Belum dikerjakan" : "Selesai",
          },
          recordId,
        );
        if (!saved) break;
        toast(
          task.status === "Selesai"
            ? "Tugas ditandai belum selesai."
            : "Satu langkah selesai. Kerja bagus!",
        );
        break;
      }
      case "filter-tasks":
        taskFilter = target.dataset.filter;
        render();
        break;
      case "clear-date-filter":
        taskDateFilter = "";
        render();
        break;
      case "today-tasks":
        taskFilter = "Semua";
        navTo("tasks", { taskDate: localDate() });
        break;
      case "date-tasks":
        taskFilter = "Semua";
        navTo("tasks", { taskDate: target.dataset.date });
        break;
      case "prev-month":
        calendarMonth = new Date(
          calendarMonth.getFullYear(),
          calendarMonth.getMonth() - 1,
          1,
        );
        render();
        break;
      case "next-month":
        calendarMonth = new Date(
          calendarMonth.getFullYear(),
          calendarMonth.getMonth() + 1,
          1,
        );
        render();
        break;
      case "department-students":
        query = "";
        studentStatus = "Semua";
        navTo("students", { department: target.dataset.department });
        break;
      case "reset-student-filters":
        query = "";
        departmentFilter = "Semua";
        studentStatus = "Semua";
        render();
        break;
      case "export-students": {
        const rows = filterStudents(
          workspace.students,
          query,
          departmentFilter,
          studentStatus,
        );
        downloadFile(`mahasiswa-${localDate()}.csv`, serializeStudents(rows));
        toast(`${rows.length} mahasiswa pada hasil filter diekspor.`);
        break;
      }
      case "export-all":
        downloadFile(
          `mahasiswa-${localDate()}.csv`,
          serializeStudents(workspace.students),
        );
        toast("Direktori diekspor.");
        break;
      case "csv-template":
        downloadFile(
          "template-mahasiswa.csv",
          serializeStudents([
            {
              nim: "DEMO-100",
              full_name: "Nama Contoh",
              department: DEPARTMENTS[0],
              email: "contoh@example.com",
              status: "Aktif",
            },
          ]),
        );
        break;
      case "import":
        importDialog();
        break;
      case "backup":
        downloadFile(
          `torray-workspace-${localDate()}.json`,
          JSON.stringify(
            { exported_at: new Date().toISOString(), mode, ...workspace },
            null,
            2,
          ),
          "application/json",
        );
        toast("Cadangan JSON diekspor.");
        break;
      case "restore":
        restoreDialog();
        break;
      case "reset-demo":
      case "clear-local":
        confirmAction({
          title:
            action === "reset-demo"
              ? "Ganti dengan contoh fiktif?"
              : "Mulai dari workspace kosong?",
          description:
            "Seluruh data lokal saat ini akan diganti. Ekspor cadangan terlebih dahulu jika masih dibutuhkan. Data cloud tidak terpengaruh.",
          label: action === "reset-demo" ? "Muat contoh" : "Kosongkan",
          action: () => {
            workspace = action === "reset-demo" ? resetLocal() : clearLocal();
            storageError = "";
            render();
            toast("Workspace lokal diperbarui.");
          },
        });
        break;
      case "retry":
        await loadCloud();
        break;
      case "signout": {
        suppressAuthEvents = true;
        let result;
        try {
          result = await supabase.auth.signOut();
        } finally {
          suppressAuthEvents = false;
        }
        if (result.error)
          throw new Error(
            "Belum berhasil keluar. Periksa koneksi lalu coba lagi.",
          );
        returnToLocal();
        toast("Kembali ke workspace lokal.");
        break;
      }
    }
  } catch (error) {
    target.disabled = false;
    handleFailure(error);
  }
});
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchDialog();
  }
  if (event.key === "Escape") {
    if ($("#appDialog")) {
      event.preventDefault();
      closeDialog();
    }
    $("#app")?.classList.remove("menu-open");
  }
});
window.addEventListener("storage", (event) => {
  if (mode === "local" && event.key === LOCAL_KEY) {
    try {
      workspace = readLocal();
      render();
      toast("Perubahan dari tab lain dimuat.");
    } catch (error) {
      handleFailure(error);
    }
  }
});

async function start() {
  try {
    workspace = readLocal();
  } catch (error) {
    storageError =
      error.message ||
      "Penyimpanan lokal tidak tersedia. Gunakan browser dengan penyimpanan aktif.";
  }
  render();
  if (supabase) {
    supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        setTimeout(recoveryDialog, 0);
        return;
      }
      if (suppressAuthEvents) return;
      if (event === "SIGNED_OUT" && mode === "cloud") {
        returnToLocal();
        toast("Sesi akun berakhir. Kembali ke workspace lokal.");
      }
      if (
        event === "SIGNED_IN" &&
        session &&
        mode === "cloud" &&
        user?.id !== session.user.id
      ) {
        activateCloudSession(session.user);
        closeDialog();
        const revision = sessionRevision;
        setTimeout(() => {
          if (revision === sessionRevision) loadCloud();
        }, 0);
      }
    });
    if (new URLSearchParams(window.location.search).get("demo") === "1") return;
    try {
      const revision = sessionRevision;
      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();
      if (revision === sessionRevision && !error && session) {
        activateCloudSession(session.user);
        await loadCloud();
      }
    } catch {
      /* The local workspace remains fully usable when cloud cannot initialize. */
    }
  }
}
start();
