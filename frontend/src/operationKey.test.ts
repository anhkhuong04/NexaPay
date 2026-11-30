import { expect, it } from "vitest";
import { newOperationKey } from "./operationKey";

it("generates distinct RFC 4122 v4 UUIDs via getRandomValues", () => {
  const uuidV4 =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const seen = new Set<string>();
  for (let i = 0; i < 64; i++) {
    const key = newOperationKey();
    expect(key).toMatch(uuidV4);
    seen.add(key);
  }
  expect(seen.size).toBe(64);
});
