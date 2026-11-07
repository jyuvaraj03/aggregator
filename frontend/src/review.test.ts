import { describe, expect, it } from "vitest";
import { transactionCardDate } from "./review";

describe("transaction preview dates", () => {
  it.each([
    ["21-09-2026 12:53:47", undefined, "Sep 21, 12:53 PM"],
    ["30-09-26", "2026-09-30T10:14", "Sep 30, 10:14 AM"],
    ["Oct 08, 2026 at 21:40:12", undefined, "Oct 8, 9:40 PM"],
    ["21-09-26, 11:24:45 IST", undefined, "Sep 21, 11:24 AM"],
    ["07/10/26", "2026-10-08T19:30", "Oct 7"],
    ["31-02-2026", undefined, "31-02-2026"],
  ])(
    "formats %s without replacing the transaction day",
    (value, receivedAt, expected) => {
      expect(transactionCardDate(value, receivedAt)).toBe(expected);
    },
  );
});
