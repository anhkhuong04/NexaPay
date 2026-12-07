import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bankDisplayName,
  dateGroupLabel,
  formatSignedVnd,
  groupByDate,
  initialsOf,
  isValidVndDigits,
  operationName,
  ratioPercentage,
  shortenId,
  statusBadgeInfo,
} from "./formatters";

test("formats signed VND strings without floating-point coercion", () => {
  assert.deepEqual(
    formatSignedVnd("9007199254740993", "OUTGOING", "SUCCEEDED"),
    { text: "−9.007.199.254.740.993 ₫", tone: "debit" },
  );
  assert.deepEqual(formatSignedVnd("50000", "INCOMING", "SUCCEEDED"), {
    text: "+50.000 ₫",
    tone: "credit",
  });
  assert.deepEqual(formatSignedVnd("50000", "OUTGOING", "FAILED"), {
    text: "50.000 ₫",
    tone: "neutral",
  });
});

test("computes safe initials, shortened IDs, and digit validation", () => {
  assert.equal(initialsOf("Nguyen Van An"), "NA");
  assert.equal(initialsOf("Alice"), "AL");
  assert.equal(initialsOf("   "), "NP");
  assert.equal(
    shortenId("1b033a27-9330-4a4d-8de3-5f7a272165bb", 6, 4),
    "1b033a…65bb",
  );
  assert.equal(isValidVndDigits("100000"), true);
  assert.equal(isValidVndDigits("0"), true);
  assert.equal(isValidVndDigits("10.000"), false);
  assert.equal(isValidVndDigits("01"), false);
});

test("groups chronological items by local calendar day", () => {
  const now = new Date(2026, 11, 7, 10, 0, 0);
  const today = new Date(2026, 11, 7, 8, 30, 0).toISOString();
  const yesterday = new Date(2026, 11, 6, 18, 0, 0).toISOString();
  assert.equal(dateGroupLabel(today, now), "Today");
  assert.equal(dateGroupLabel(yesterday, now), "Yesterday");
  const groups = groupByDate(
    [
      { id: "1", at: today },
      { id: "2", at: today },
      { id: "3", at: yesterday },
    ],
    (item) => item.at,
    now,
  );
  assert.equal(groups.length, 2);
  assert.equal(groups[0]?.items.length, 2);
  assert.equal(groups[1]?.items.length, 1);
});

test("computes BigInt-safe refund ratios and status tones", () => {
  assert.equal(ratioPercentage("15000", "40000"), 37);
  assert.equal(ratioPercentage("40000", "40000"), 100);
  assert.equal(ratioPercentage("0", "40000"), 0);
  assert.equal(statusBadgeInfo("NEEDS_REVIEW").tone, "warning");
  assert.equal(statusBadgeInfo("SUCCEEDED").tone, "success");
  assert.equal(statusBadgeInfo("FAILED").tone, "danger");
});

test("formats bank and operation labels without simulator markers", () => {
  assert.equal(
    bankDisplayName("Demo Bank Alpha (Simulated Domestic)"),
    "Bank Alpha",
  );
  assert.equal(bankDisplayName("Vietcombank"), "Vietcombank");
  assert.equal(operationName.DEMO_FUNDING, "Wallet top-up");
});
