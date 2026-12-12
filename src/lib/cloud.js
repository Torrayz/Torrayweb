/** Retrieve all owned rows without silently truncating at a project's row cap. */
export async function fetchOwnedRows(
  client,
  table,
  columns,
  userId,
  limit = 5000,
) {
  const rows = [];
  let total = null;
  while (rows.length < limit) {
    const { data, error, count } = await client
      .from(table)
      .select(columns, rows.length === 0 ? { count: "exact" } : undefined)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(rows.length, Math.min(rows.length + 499, limit - 1));
    if (error) throw error;
    if (total === null && typeof count === "number") total = count;
    if (total !== null && total > limit)
      throw new Error(
        `Workspace memiliki lebih dari ${limit} data. Gunakan paginasi server untuk dataset ini.`,
      );
    if (!Array.isArray(data)) throw new Error("Format data cloud tidak valid.");
    rows.push(...data);
    if (total !== null && rows.length >= total) return rows;
    if (!data.length) {
      if (total !== null && rows.length < total)
        throw new Error("Data cloud berubah saat dimuat. Coba lagi.");
      return rows;
    }
    if (total === null && data.length < 500) return rows;
  }
  if (total === null || total > rows.length)
    throw new Error(
      "Data cloud mencapai batas pemuatan. Tidak menampilkan hasil sebagian.",
    );
  return rows;
}
