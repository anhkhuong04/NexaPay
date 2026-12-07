import { checkoutConfig } from "../src/checkout-config";
import { parseCheckoutLink } from "../src/checkout-link";

export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}) {
  const { origin, scheme } = checkoutConfig();
  if (path.startsWith(`${scheme}://expo-development-client/`)) return path;
  const ref = parseCheckoutLink(path, origin, scheme);
  return ref ? `/pay/${ref}` : "/";
}
