import { test } from "node:test";
import assert from "node:assert/strict";
import { formatLag, getDevBackup, DEV_BACKUP_ID } from "../server/backup.js";

test("dev backup helper does not throw", () => {
  const dev = getDevBackup();
  if (dev) {
    assert.equal(dev.id, DEV_BACKUP_ID);
    assert.equal(dev.testingOnly, true);
    assert.ok(dev.sizeBytes > 0);
  }
});

test("lag under a minute", () => {
  const lag = formatLag(12_000);
  assert.equal(lag.label, "in sync");
});

test("duration helper", async () => {
  const { formatDuration } = await import("../server/backup.js");
  assert.equal(formatDuration(((2 * 60) + 5) * 60 * 1000).text, "2h 5m");
});

test("lag hours and minutes", () => {
  const lag = formatLag(((4 * 60) + 12) * 60 * 1000);
  assert.equal(lag.text, "4h 12m");
  assert.match(lag.label, /behind live/);
});

test("negative lag is ahead", () => {
  const lag = formatLag(-90_000);
  assert.match(lag.label, /ahead/);
});
