import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { rebaseSeedStoreFileIfNeeded } from "./persistence.ts";

test("rebases a bundled seed for alpha/beta and removes its one-time marker", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "navig8r-seed-rebase-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const dataFile = path.join(directory, "store.json");
  const authoredAt = Date.now() - 3 * 86_400_000;
  const seed = {
    seedTimestampUtcMs: authoredAt,
    createdAtUtcMs: authoredAt - 60_000,
    timestamp: authoredAt - 120_000,
    windowStart: new Date(authoredAt).toISOString(),
    billDate: new Date(authoredAt).toISOString().slice(0, 10),
  };
  fs.writeFileSync(dataFile, JSON.stringify(seed));

  assert.equal(rebaseSeedStoreFileIfNeeded(dataFile, "alpha"), true);
  const rebased = JSON.parse(fs.readFileSync(dataFile, "utf8"));
  const now = Date.now();
  assert.equal("seedTimestampUtcMs" in rebased, false);
  assert.ok(Math.abs(rebased.createdAtUtcMs - (now - 60_000)) < 2_000);
  assert.ok(Math.abs(rebased.timestamp - (now - 120_000)) < 2_000);
  assert.ok(Math.abs(Date.parse(rebased.windowStart) - now) < 2_000);
  assert.equal(rebased.billDate, new Date(now).toISOString().slice(0, 10));
  assert.equal(rebaseSeedStoreFileIfNeeded(dataFile, "beta"), false);
});

test("production leaves the bundled seed file untouched", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "navig8r-seed-production-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const dataFile = path.join(directory, "store.json");
  const original = JSON.stringify({ seedTimestampUtcMs: 1, createdAtUtcMs: 2 });
  fs.writeFileSync(dataFile, original);

  assert.equal(rebaseSeedStoreFileIfNeeded(dataFile, "production"), false);
  assert.equal(fs.readFileSync(dataFile, "utf8"), original);
});
