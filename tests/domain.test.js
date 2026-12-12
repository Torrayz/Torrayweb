import test from "node:test";
import assert from "node:assert/strict";
import {
  createDemoState,
  filterStudents,
  getTaskTiming,
  isValidDate,
  parseCSV,
  prepareImport,
  serializeStudents,
  sortTasks,
  validateStudent,
  validateTask,
  validateWorkspace,
} from "../src/lib/domain.js";

const student = {
  nim: "20260001",
  full_name: "Alya Test",
  department: "Teknik Informatika",
  email: "alya@example.com",
  status: "Aktif",
};

test("student records trim values, reject duplicates case-insensitively, and allow the same edited record", () => {
  const existing = [{ ...student, id: "one", nim: "ABC-123" }];
  assert.match(
    validateStudent({ ...student, nim: " abc-123 " }, existing).error,
    /sudah digunakan/,
  );
  assert.equal(
    validateStudent({ ...student, nim: " abc-123 " }, existing, "one").data.nim,
    "abc-123",
  );
  assert.equal(validateStudent({ ...student, email: " " }).data.email, null);
  assert.ok(validateStudent({ ...student, full_name: "  " }).error);
  assert.ok(validateStudent({ ...student, email: "not-an-email" }).error);
  assert.ok(validateStudent({ ...student, department: "Unknown" }).error);
});

test("search applies text, department and status together without changing input order", () => {
  const students = [
    { ...student, id: "1" },
    {
      ...student,
      id: "2",
      full_name: "Raka",
      email: "raka@example.com",
      department: "Manajemen",
      status: "Cuti",
    },
  ];
  assert.equal(
    filterStudents(students, "ALYA", "Teknik Informatika", "Aktif").length,
    1,
  );
  assert.equal(
    filterStudents(students, "20260001", "Manajemen", "Cuti")[0].id,
    "2",
  );
  assert.equal(filterStudents(students, "ALYA", "Manajemen").length, 0);
  assert.equal(students[0].id, "1");
});

test("task dates reject calendar rollovers and task status is constrained", () => {
  assert.equal(isValidDate("2026-02-29"), false);
  assert.equal(isValidDate("2028-02-29"), true);
  assert.equal(isValidDate("2026-13-01"), false);
  assert.ok(validateTask({ title: "Valid task", status: "Unknown" }).error);
  assert.ok(
    validateTask({ title: "Valid task", due_date: "2026-02-30" }).error,
  );
  assert.equal(
    validateTask({ title: " Valid task ", due_date: "" }).data.due_date,
    null,
  );
});

test("deadline states distinguish overdue, today, unscheduled and completed tasks", () => {
  const base = { title: "Task", status: "Belum dikerjakan" };
  assert.equal(
    getTaskTiming({ ...base, due_date: "2026-01-01" }, "2026-01-02"),
    "overdue",
  );
  assert.equal(
    getTaskTiming({ ...base, due_date: "2026-01-02" }, "2026-01-02"),
    "today",
  );
  assert.equal(
    getTaskTiming({ ...base, due_date: null }, "2026-01-02"),
    "unscheduled",
  );
  assert.equal(
    getTaskTiming(
      { ...base, due_date: "2026-01-01", status: "Selesai" },
      "2026-01-02",
    ),
    "done",
  );
});

test("tasks sort by due date with completed tasks after open tasks", () => {
  const tasks = [
    { title: "Unscheduled", status: "Belum dikerjakan" },
    { title: "Finished", status: "Selesai", due_date: "2026-01-01" },
    { title: "Next", status: "Sedang dikerjakan", due_date: "2026-01-03" },
    { title: "First", status: "Belum dikerjakan", due_date: "2026-01-02" },
  ];
  assert.deepEqual(
    sortTasks(tasks).map((task) => task.title),
    ["First", "Next", "Unscheduled", "Finished"],
  );
  assert.equal(tasks[0].title, "Unscheduled");
});

test("CSV parser handles BOM, quoted commas, newlines and escaped quotes", () => {
  assert.deepEqual(
    parseCSV('\uFEFFA,B\r\n"one, two","a ""quote"""\r\n"line\nbreak",last'),
    [
      ["A", "B"],
      ["one, two", 'a "quote"'],
      ["line\nbreak", "last"],
    ],
  );
  assert.throws(() => parseCSV('a,b\n"unclosed,hello'), /belum ditutup/);
  assert.throws(
    () => parseCSV('a,b\n"closed"oops,hello'),
    /setelah tanda kutip/,
  );
});

test("CSV preview identifies invalid and duplicate rows before any save", () => {
  const csv =
    "NIM,Nama,Program Studi,Email,Status\nDEMO-1,Valid Name,Teknik Informatika,,Aktif\ndemo-1,Duplicate Name,Teknik Informatika,,Aktif\nDEMO-2,Bad Email,Teknik Informatika,wrong,Aktif";
  const result = prepareImport(csv);
  assert.equal(result.valid.length, 1);
  assert.equal(result.errors.length, 2);
  assert.deepEqual(
    result.errors.map((error) => error.row),
    [3, 4],
  );
  assert.match(result.errors[0].message, /sudah digunakan/);
  assert.equal(
    prepareImport(
      "NIM,Nama,Program Studi\n20260001,Alya Test,Teknik Informatika",
      [student],
    ).errors.length,
    1,
  );
});

test("CSV rejects missing headers, mismatched columns, duplicate headers, and large row counts", () => {
  assert.throws(() => prepareImport("Email\na@example.com"), /Header wajib/);
  assert.throws(
    () =>
      prepareImport(
        "NIM,Nama,Program Studi,NIM\nABC,Name,Teknik Informatika,DEF",
      ),
    /duplikat/,
  );
  assert.equal(
    prepareImport("NIM,Nama,Program Studi\nABC,Name").errors.length,
    1,
  );
  assert.throws(
    () =>
      prepareImport(
        "NIM,Nama,Program Studi\n" +
          Array.from(
            { length: 501 },
            (_, i) => `ABC${i},Name,Teknik Informatika`,
          ).join("\n"),
      ),
    /500/,
  );
});

test("CSV export protects spreadsheet formulas while preserving names and quotes", () => {
  const csv = serializeStudents([
    { ...student, full_name: "=SUM(1,2)", email: "+cmd@example.com" },
    { ...student, nim: "20260002", full_name: 'Alya "Putri"' },
  ]);
  const parsed = parseCSV(csv);
  assert.equal(parsed[1][1], "'=SUM(1,2)");
  assert.equal(parsed[1][3], "'+cmd@example.com");
  assert.equal(parsed[2][1], 'Alya "Putri"');
});

test("JSON backup round-trips and discards unrecognized fields including cloud user identifiers", () => {
  const demo = createDemoState();
  const result = validateWorkspace({
    ...JSON.parse(JSON.stringify(demo)),
    mode: "cloud",
    students: demo.students.map((record) => ({
      ...record,
      user_id: "private-cloud-id",
    })),
  });
  assert.deepEqual(result, demo);
  assert.equal(result.students[0].user_id, undefined);
});

test("invalid backup structure, dates, statuses, and duplicate IDs never enter the store", () => {
  const demo = createDemoState();
  assert.throws(() => validateWorkspace({ ...demo, version: 2 }), /Format/);
  assert.throws(
    () =>
      validateWorkspace({
        ...demo,
        tasks: [{ ...demo.tasks[0], due_date: "broken" }],
      }),
    /Tanggal/,
  );
  assert.throws(
    () =>
      validateWorkspace({
        ...demo,
        tasks: [{ ...demo.tasks[0], status: "Unknown" }],
      }),
    /Status/,
  );
  assert.throws(
    () =>
      validateWorkspace({
        ...demo,
        students: [
          demo.students[0],
          { ...demo.students[1], id: demo.students[0].id },
        ],
      }),
    /ID/,
  );
  assert.throws(
    () =>
      validateWorkspace({
        ...demo,
        students: [
          demo.students[0],
          { ...demo.students[1], nim: demo.students[0].nim },
        ],
      }),
    /NIM duplikat/,
  );
  assert.throws(
    () =>
      validateWorkspace({
        ...demo,
        activity: [
          { id: "activity", description: "Test", created_at: "not a date" },
        ],
      }),
    /Tanggal/,
  );
});

test("all initial sample student identities and tasks are explicitly fictional", () => {
  const demo = createDemoState();
  assert.equal(demo.students.length, 6);
  assert.ok(
    demo.students.every(
      (record) =>
        record.nim.startsWith("DEMO-") && record.email.endsWith("@example.com"),
    ),
  );
  assert.ok(demo.tasks.every((task) => task.is_demo));
  assert.equal(demo.profile.nim, "");
  assert.deepEqual(validateWorkspace(demo), demo);
});
