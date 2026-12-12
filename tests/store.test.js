import test from "node:test";
import assert from "node:assert/strict";
import { createDemoState } from "../src/lib/domain.js";
import { LOCAL_KEY, readLocal, writeLocal } from "../src/lib/store.js";

const memory = new Map();
globalThis.localStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value),
};

test("first visit seeds fictional data once and subsequent reads retain user changes", () => {
  memory.clear();
  const first = readLocal();
  first.profile.full_name = "Test User";
  writeLocal(first);
  assert.equal(readLocal().profile.full_name, "Test User");
  assert.equal(readLocal().students.length, 6);
});

test("corrupt browser data remains untouched until the user chooses recovery", () => {
  const malformed = "{unreadable";
  memory.set(LOCAL_KEY, malformed);
  assert.throws(() => readLocal(), /Data lokal tidak dapat dibaca/);
  assert.equal(memory.get(LOCAL_KEY), malformed);
});

test("quota failures do not report successful saves or replace the existing data", () => {
  const current = JSON.stringify(createDemoState());
  memory.set(LOCAL_KEY, current);
  const previous = localStorage.setItem;
  localStorage.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  try {
    assert.throws(() => writeLocal(createDemoState()), /Data belum disimpan/);
    assert.equal(memory.get(LOCAL_KEY), current);
  } finally {
    localStorage.setItem = previous;
  }
});
