import test from "node:test";
import assert from "node:assert/strict";
import { clockParts } from "../command/src/clock.ts";

test("the header clock is 24-hour Fresno time with its date", () => {
  assert.deepEqual(clockParts(new Date("2026-12-31T00:45:10Z")), { time: "16:45:10", zone: "PST", date: "Wed, Dec 30" });
  assert.deepEqual(clockParts(new Date("2026-07-01T16:05:09Z")), { time: "09:05:09", zone: "PDT", date: "Wed, Jul 1" });
});

test("midnight reads 00:00:00 on the new day, never 24:00:00", () => {
  assert.deepEqual(clockParts(new Date("2027-01-01T08:00:00Z")), { time: "00:00:00", zone: "PST", date: "Fri, Jan 1" });
});
