import test from "node:test";
import assert from "node:assert/strict";
import { fetchOwnedRows } from "../src/lib/cloud.js";

function fakeClient(
  records,
  {
    cap = 500,
    total = records.length,
    fail = false,
    disappearAt = Infinity,
  } = {},
) {
  const calls = [];
  return {
    calls,
    from(table) {
      const request = { table };
      return {
        select(columns, options) {
          request.columns = columns;
          request.count = options?.count;
          return this;
        },
        eq(column, value) {
          request.owner = [column, value];
          return this;
        },
        order() {
          return this;
        },
        async range(start, end) {
          calls.push({ ...request, start, end });
          return {
            data:
              start >= disappearAt
                ? []
                : records.slice(start, Math.min(start + cap, end + 1)),
            error: fail ? new Error("Connection failed") : null,
            count: request.count ? total : null,
          };
        },
      };
    },
  };
}

test("cloud pagination follows exact counts even when the server cap is smaller than the requested page", async () => {
  const rows = Array.from({ length: 7 }, (_, index) => ({ id: String(index) }));
  const client = fakeClient(rows, { cap: 2 });
  const result = await fetchOwnedRows(
    client,
    "student_records",
    "id",
    "owner-a",
  );
  assert.deepEqual(result, rows);
  assert.deepEqual(
    client.calls.map((call) => call.start),
    [0, 2, 4, 6],
  );
  assert.ok(
    client.calls.every(
      (call) => call.owner[0] === "user_id" && call.owner[1] === "owner-a",
    ),
  );
  assert.equal(client.calls.filter((call) => call.count === "exact").length, 1);
});

test("cloud pagination does not present partial totals beyond the workspace limit", async () => {
  const client = fakeClient([{ id: "1" }], { total: 5001 });
  await assert.rejects(
    () => fetchOwnedRows(client, "student_records", "id", "owner-a"),
    /lebih dari 5000/,
  );
});

test("cloud errors and rows disappearing midway are surfaced instead of returning partial data", async () => {
  await assert.rejects(
    () =>
      fetchOwnedRows(
        fakeClient([], { fail: true }),
        "student_records",
        "id",
        "owner-a",
      ),
    /Connection failed/,
  );
  const changing = fakeClient([{ id: "1" }, { id: "2" }, { id: "3" }], {
    cap: 1,
    disappearAt: 1,
  });
  await assert.rejects(
    () => fetchOwnedRows(changing, "student_records", "id", "owner-a"),
    /berubah saat dimuat/,
  );
});
