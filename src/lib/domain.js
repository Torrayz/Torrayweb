export const DEPARTMENTS = [
  "Teknik Informatika",
  "Sistem Informasi",
  "Manajemen",
  "Akuntansi",
  "Ilmu Komunikasi",
];
export const STUDENT_STATUSES = ["Aktif", "Cuti", "Lulus"];
export const TASK_STATUSES = [
  "Belum dikerjakan",
  "Sedang dikerjakan",
  "Selesai",
];
export const escapeHtml = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
export const initials = (name) =>
  String(name || "Workspace")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
export function localDate(date = new Date()) {
  const year = date.getFullYear();
  return `${year}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function shiftDate(days, base = new Date()) {
  const date = new Date(base);
  date.setDate(date.getDate() + days);
  return localDate(date);
}
export function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00`);
  return Number.isFinite(date.getTime()) && localDate(date) === value;
}
export function validateStudent(value, students = [], currentId = "") {
  const data = {
    nim: String(value.nim || "").trim(),
    full_name: String(value.full_name || "").trim(),
    department: String(value.department || "").trim(),
    email: String(value.email || "").trim(),
    status: String(value.status || "Aktif").trim(),
  };
  if (!/^[A-Za-z0-9._-]{3,24}$/.test(data.nim))
    return {
      error:
        "NIM harus 3–24 karakter berupa huruf, angka, titik, garis, atau garis bawah.",
    };
  if (data.full_name.length < 2 || data.full_name.length > 100)
    return { error: "Nama lengkap harus 2–100 karakter." };
  if (!DEPARTMENTS.includes(data.department))
    return { error: "Pilih program studi yang tersedia." };
  if (
    data.email &&
    (data.email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))
  )
    return { error: "Format email tidak valid." };
  if (!STUDENT_STATUSES.includes(data.status))
    return { error: "Status mahasiswa tidak valid." };
  if (
    students.some(
      (student) =>
        student.id !== currentId &&
        student.nim.toLowerCase() === data.nim.toLowerCase(),
    )
  )
    return { error: `NIM ${data.nim} sudah digunakan.` };
  return { data: { ...data, email: data.email || null } };
}
export function validateTask(value) {
  const data = {
    title: String(value.title || "").trim(),
    course_name: String(value.course_name || "").trim(),
    description: String(value.description || "").trim(),
    status: String(value.status || TASK_STATUSES[0]),
    due_date: String(value.due_date || ""),
  };
  if (data.title.length < 3 || data.title.length > 120)
    return { error: "Judul tugas harus 3–120 karakter." };
  if (data.course_name.length > 100 || data.description.length > 2000)
    return {
      error:
        "Mata kuliah maksimal 100 karakter dan catatan maksimal 2.000 karakter.",
    };
  if (!TASK_STATUSES.includes(data.status))
    return { error: "Status tugas tidak valid." };
  if (data.due_date && !isValidDate(data.due_date))
    return { error: "Tanggal tenggat tidak valid." };
  return { data: { ...data, due_date: data.due_date || null } };
}
export function filterStudents(
  students,
  query = "",
  department = "Semua",
  status = "Semua",
) {
  const keyword = query.trim().toLowerCase();
  return students.filter(
    (student) =>
      (department === "Semua" || student.department === department) &&
      (status === "Semua" || student.status === status) &&
      [student.nim, student.full_name, student.email, student.department]
        .join(" ")
        .toLowerCase()
        .includes(keyword),
  );
}
export function getTaskTiming(task, today = localDate()) {
  if (task.status === "Selesai") return "done";
  if (!task.due_date) return "unscheduled";
  return task.due_date < today
    ? "overdue"
    : task.due_date === today
      ? "today"
      : "upcoming";
}
export function sortTasks(tasks) {
  return [...tasks].sort(
    (a, b) =>
      Number(a.status === "Selesai") - Number(b.status === "Selesai") ||
      (a.due_date || "9999").localeCompare(b.due_date || "9999") ||
      a.title.localeCompare(b.title),
  );
}
export function parseCSV(text) {
  const source = String(text).replace(/^\uFEFF/, "");
  if (source.length > 1_000_000) throw new Error("Ukuran CSV maksimal 1 MB.");
  const rows = [];
  let row = [],
    cell = "",
    quoted = false,
    afterQuote = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (char === '"') {
        quoted = false;
        afterQuote = true;
      } else cell += char;
    } else if (char === '"') {
      if (cell.length || afterQuote)
        throw new Error("Format tanda kutip CSV tidak valid.");
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
      afterQuote = false;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index++;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
      afterQuote = false;
    } else if (afterQuote) {
      if (char !== " " && char !== "\t")
        throw new Error("Format CSV tidak valid setelah tanda kutip.");
    } else cell += char;
  }
  if (quoted) throw new Error("Ada tanda kutip CSV yang belum ditutup.");
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}
export function prepareImport(text, existing = []) {
  const rows = parseCSV(text);
  if (rows.length < 2)
    throw new Error(
      "CSV harus memiliki header dan setidaknya satu baris data.",
    );
  if (rows.length > 501) throw new Error("Maksimal 500 mahasiswa per impor.");
  const aliases = {
    nim: "nim",
    nama: "full_name",
    "nama lengkap": "full_name",
    full_name: "full_name",
    "program studi": "department",
    department: "department",
    email: "email",
    status: "status",
  };
  const headers = rows[0].map((header) => aliases[header.trim().toLowerCase()]);
  if (
    !["nim", "full_name", "department"].every((field) =>
      headers.includes(field),
    )
  )
    throw new Error(
      "Header wajib: NIM, Nama, Program Studi. Email dan Status boleh ditambahkan.",
    );
  if (new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length)
    throw new Error("CSV memiliki header duplikat.");
  const valid = [],
    errors = [];
  rows.slice(1).forEach((cells, index) => {
    if (cells.length !== headers.length) {
      errors.push({
        row: index + 2,
        message: "Jumlah kolom tidak sesuai header.",
      });
      return;
    }
    const record = {};
    headers.forEach((key, cellIndex) => {
      if (key) record[key] = cells[cellIndex];
    });
    const result = validateStudent(record, [...existing, ...valid]);
    if (result.error) errors.push({ row: index + 2, message: result.error });
    else valid.push(result.data);
  });
  return { valid, errors, total: rows.length - 1 };
}
export function serializeStudents(students) {
  const safe = (value) => {
    let text = String(value ?? "");
    if (/^[\s]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return (
    "\uFEFF" +
    [
      ["NIM", "Nama", "Program Studi", "Email", "Status"],
      ...students.map((student) => [
        student.nim,
        student.full_name,
        student.department,
        student.email,
        student.status,
      ]),
    ]
      .map((row) => row.map(safe).join(","))
      .join("\r\n")
  );
}
export function createDemoState() {
  const created_at = new Date().toISOString();
  const students = [
    ["Alya Putri", "DEMO-001", "Teknik Informatika", "Aktif"],
    ["Raka Pratama", "DEMO-002", "Sistem Informasi", "Aktif"],
    ["Nadia Rahma", "DEMO-003", "Manajemen", "Aktif"],
    ["Dimas Ardi", "DEMO-004", "Teknik Informatika", "Cuti"],
    ["Salsa Nabila", "DEMO-005", "Akuntansi", "Aktif"],
    ["Fajar Aditya", "DEMO-006", "Ilmu Komunikasi", "Lulus"],
  ].map(([full_name, nim, department, status], index) => ({
    id: `demo-student-${index}`,
    full_name,
    nim,
    department,
    status,
    email: `${full_name.split(" ")[0].toLowerCase()}@example.com`,
    created_at,
  }));
  const tasks = [
    {
      title: "Rancang antarmuka aplikasi",
      course_name: "Interaksi Manusia & Komputer",
      description:
        "Buat wireframe halaman utama dan jelaskan alur pengguna. Tinjau kontras warna, label formulir, serta navigasi keyboard.",
      status: "Sedang dikerjakan",
      due_date: shiftDate(0),
    },
    {
      title: "Selesaikan skema basis data",
      course_name: "Basis Data",
      description:
        "Gambarkan relasi tabel mahasiswa, kelas, dan mata kuliah. Periksa primary key, foreign key, dan normalisasi.",
      status: "Belum dikerjakan",
      due_date: shiftDate(2),
    },
    {
      title: "Review materi algoritma",
      course_name: "Algoritma & Pemrograman",
      description:
        "Tulis contoh pencarian biner dan jelaskan kompleksitasnya. Catat pertanyaan untuk diskusi berikutnya.",
      status: "Belum dikerjakan",
      due_date: shiftDate(4),
    },
    {
      title: "Dokumentasi proyek mini",
      course_name: "Pemrograman Web",
      description:
        "Tulis tujuan, panduan instalasi, dan cara menggunakan fitur utama aplikasi.",
      status: "Selesai",
      due_date: shiftDate(-1),
    },
    {
      title: "Latihan query SQL",
      course_name: "Basis Data",
      description:
        "Latihan SELECT, JOIN, GROUP BY, dan agregasi menggunakan dataset contoh.",
      status: "Selesai",
      due_date: shiftDate(-3),
    },
  ].map((task, index) => ({
    ...task,
    id: `demo-task-${index}`,
    is_demo: true,
    created_at,
  }));
  return {
    version: 1,
    students,
    tasks,
    profile: {
      full_name: "Teman belajar",
      nim: "",
      study_program: "Teknik Informatika",
      email: "",
    },
    activity: [],
  };
}

export function validateWorkspace(candidate) {
  if (
    !candidate ||
    typeof candidate !== "object" ||
    candidate.version !== 1 ||
    !Array.isArray(candidate.students) ||
    !Array.isArray(candidate.tasks) ||
    !candidate.profile ||
    typeof candidate.profile !== "object" ||
    !Array.isArray(candidate.activity)
  )
    throw new Error(
      "Format workspace tidak valid. Gunakan cadangan JSON Torray Student versi 1.",
    );
  if (candidate.students.length > 5000 || candidate.tasks.length > 5000)
    throw new Error("Cadangan melebihi batas 5.000 mahasiswa atau tugas.");
  const text = (value, max, label, optional = false) => {
    if (optional && (value === null || value === undefined)) return "";
    if (typeof value !== "string" || value.length > max)
      throw new Error(`${label} dalam cadangan tidak valid.`);
    return value;
  };
  const id = (value, used) => {
    const result = text(value, 150, "ID");
    if (!result || used.has(result))
      throw new Error("ID data kosong atau duplikat dalam cadangan.");
    used.add(result);
    return result;
  };
  const timestamp = (value) => {
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T/.test(value) ||
      !Number.isFinite(Date.parse(value))
    )
      throw new Error("Tanggal aktivitas dalam cadangan tidak valid.");
    return value;
  };
  const studentIds = new Set(),
    taskIds = new Set(),
    nims = new Set();
  const students = candidate.students.map((student) => {
    if (!student || typeof student !== "object")
      throw new Error("Data mahasiswa dalam cadangan tidak valid.");
    ["nim", "full_name", "department", "status"].forEach((field) =>
      text(student[field], 120, field),
    );
    text(student.email, 120, "Email", true);
    const result = validateStudent(student);
    if (result.error) throw new Error(result.error);
    if (nims.has(result.data.nim.toLowerCase()))
      throw new Error("NIM duplikat dalam cadangan.");
    nims.add(result.data.nim.toLowerCase());
    return {
      id: id(student.id, studentIds),
      ...result.data,
      created_at: timestamp(student.created_at),
    };
  });
  const tasks = candidate.tasks.map((task) => {
    if (!task || typeof task !== "object")
      throw new Error("Data tugas dalam cadangan tidak valid.");
    text(task.title, 120, "Judul");
    text(task.status, 40, "Status tugas");
    text(task.course_name, 100, "Mata kuliah", true);
    text(task.description, 2000, "Catatan", true);
    text(task.due_date, 10, "Tenggat", true);
    if (typeof task.is_demo !== "boolean")
      throw new Error("Penanda contoh tugas dalam cadangan tidak valid.");
    const result = validateTask(task);
    if (result.error) throw new Error(result.error);
    return {
      id: id(task.id, taskIds),
      ...result.data,
      is_demo: task.is_demo,
      created_at: timestamp(task.created_at),
    };
  });
  const profile = {
    full_name: text(
      candidate.profile.full_name,
      100,
      "Nama profil",
      true,
    ).trim(),
    nim: text(candidate.profile.nim, 24, "NIM profil", true).trim(),
    study_program: text(
      candidate.profile.study_program,
      100,
      "Program studi profil",
      true,
    ).trim(),
    email: text(candidate.profile.email, 120, "Email profil", true).trim(),
  };
  if (profile.study_program && !DEPARTMENTS.includes(profile.study_program))
    throw new Error("Program studi profil dalam cadangan tidak valid.");
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email))
    throw new Error("Email profil dalam cadangan tidak valid.");
  const activityIds = new Set();
  const activity = candidate.activity.slice(0, 30).map((item) => {
    if (!item || typeof item !== "object")
      throw new Error("Aktivitas dalam cadangan tidak valid.");
    return {
      id: id(item.id, activityIds),
      description: text(item.description, 500, "Deskripsi aktivitas"),
      created_at: timestamp(item.created_at),
    };
  });
  return { version: 1, students, tasks, profile, activity };
}
