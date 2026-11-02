import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
export async function post(
  page: Page,
  path: string,
  body: unknown,
  key?: string,
) {
  const csrf = await (await page.request.get("/api/v1/auth/csrf")).json();
  return page.request.post(`/api/v1${path}`, {
    headers: {
      [csrf.headerName]: csrf.token,
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    data: body,
  });
}
export async function account(page: Page, name = "P1b Demo") {
  const credentials = {
    email: `${crypto.randomUUID()}@example.test`,
    password: "DemoWallet2026!",
  };
  expect(
    (
      await post(page, "/auth/register", { ...credentials, displayName: name })
    ).status(),
  ).toBe(201);
  expect((await post(page, "/auth/login", credentials)).status()).toBe(200);
  return (await (await page.request.get("/api/v1/auth/session")).json())
    .userId as string;
}
export async function fund(page: Page) {
  expect(
    (
      await post(
        page,
        "/demo-fundings",
        { amount: "100000", currency: "VND" },
        crypto.randomUUID(),
      )
    ).status(),
  ).toBe(201);
}
export function role(target: string, action: "GRANT" | "REVOKE") {
  if (!/^[0-9a-f-]{36}$/i.test(target))
    throw new Error("Invalid fixture target");
  execFileSync(
    "docker",
    [
      "compose",
      "--env-file",
      "../.env",
      "-f",
      "../infra/compose.yaml",
      "exec",
      "-T",
      "db",
      "psql",
      "-U",
      "nexapay_owner",
      "-d",
      "nexapay",
      "-v",
      `target=${target}`,
      "-v",
      `action=${action}`,
      "-v",
      "reason=Connected acceptance fixture",
      "-v",
      "operator=e2e-local-operator",
    ],
    {
      input: readFileSync(
        new URL("../../infra/admin-access.sql", import.meta.url),
        "utf8",
      ),
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
}
