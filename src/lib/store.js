import { createDemoState, validateWorkspace } from "./domain.js";
export const LOCAL_KEY =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("demo") === "1"
    ? "torray-student-demo-v1"
    : "torray-student-workspace-v1";
export function readLocal() {
  const raw = localStorage.getItem(LOCAL_KEY);
  if (!raw) {
    const demo = createDemoState();
    writeLocal(demo);
    return demo;
  }
  try {
    return validateWorkspace(JSON.parse(raw));
  } catch {
    throw new Error(
      "Data lokal tidak dapat dibaca. Pulihkan cadangan atau reset workspace melalui Pengaturan. Data browser belum diubah.",
    );
  }
}
export function writeLocal(data) {
  const valid = validateWorkspace(data);
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(valid));
  } catch {
    throw new Error(
      "Penyimpanan browser tidak tersedia atau penuh. Data belum disimpan; coba ekspor data lalu kosongkan ruang.",
    );
  }
}
export function resetLocal() {
  const demo = createDemoState();
  writeLocal(demo);
  return demo;
}
export function clearLocal() {
  const empty = {
    version: 1,
    students: [],
    tasks: [],
    profile: { full_name: "", nim: "", study_program: "", email: "" },
    activity: [],
  };
  writeLocal(empty);
  return empty;
}
export function downloadFile(filename, text, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
