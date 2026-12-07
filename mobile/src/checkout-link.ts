import { z } from "zod";

export function checkoutRef(value: unknown) {
  const parsed = z.uuid().safeParse(value);
  return parsed.success ? parsed.data.toLowerCase() : undefined;
}

export function parseCheckoutLink(
  input: string,
  allowedOrigin: string | undefined,
  scheme: string,
) {
  const text = input.trim();
  if (!text || text.length > 2048) return undefined;
  const appPrefix = `${scheme}://pay/`;
  if (text.startsWith(appPrefix))
    return checkoutRef(text.slice(appPrefix.length));
  if (!allowedOrigin || !/^https?:\/\/[^/?#\\@\s]+\/pay\/[^/?#\\]+$/.test(text))
    return undefined;
  try {
    const url = new URL(text);
    if (url.origin === allowedOrigin && !url.username && !url.password) {
      return checkoutRef(url.pathname.slice("/pay/".length));
    }
  } catch {
    return undefined;
  }
}
