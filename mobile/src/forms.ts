import { z } from "zod";

export const signIn = z.object({
  email: z
    .string()
    .trim()
    .max(254)
    .pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password.").max(128),
});

function utf8Length(value: string) {
  let bytes = 0;
  for (const char of value) {
    const cp = char.codePointAt(0) ?? 0;
    bytes += cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
  }
  return bytes;
}

export const signUp = signIn.extend({
  displayName: z
    .string()
    .trim()
    .refine(
      (name) =>
        Array.from(name).length >= 1 &&
        Array.from(name).length <= 80 &&
        !/[\u0000-\u001f\u007f-\u009f]/.test(name),
      "Enter a display name of 1–80 characters.",
    ),
  password: z
    .string()
    .refine(
      (password) =>
        Array.from(password).length >= 12 &&
        Array.from(password).length <= 64 &&
        utf8Length(password) <= 72,
      "Use 12–64 characters and at most 72 UTF-8 bytes.",
    ),
});

export function formatVnd(value: string) {
  return `${value.replace(/\B(?=(?:\d{3})+$)/g, ".")} ₫`;
}
