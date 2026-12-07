import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCheckoutLink } from "./checkout-link";

const ref = "1b033a27-9330-4a4d-8de3-5f7a272165bb";
const origin = "https://wallet.example.test";

test("recognizes the configured Web Business URL and the app's payment link", () => {
  assert.equal(
    parseCheckoutLink(
      ` ${origin}/pay/${ref.toUpperCase()} `,
      origin,
      "nexapay",
    ),
    ref,
  );
  assert.equal(
    parseCheckoutLink(`nexapay://pay/${ref}`, origin, "nexapay"),
    ref,
  );
  const lan = "http://127.0.0.1:8080";
  assert.equal(parseCheckoutLink(`${lan}/pay/${ref}`, lan, "nexapay-dev"), ref);
});

test("rejects untrusted origins, ambiguous URLs and non-checkout paths", () => {
  const invalid = [
    `http://wallet.example.test/pay/${ref}`,
    `https://wallet.example.test:8080/pay/${ref}`,
    `https://wallet.example.test.evil.test/pay/${ref}`,
    `https://evil.test@wallet.example.test/pay/${ref}`,
    `https://@wallet.example.test/pay/${ref}`,
    `${origin}/go/../pay/${ref}`,
    `${origin}/pay/${ref}/`,
    `${origin}/pay/${ref}?amount=100`,
    `${origin}/pay/${ref}#`,
    `${origin}/PAY/${ref}`,
    `${origin}/pay/nope`,
    `nexapay-dev://pay/${ref}`,
    `nexapay://pay/${ref}?anything=1`,
  ];
  for (const value of invalid) {
    assert.equal(parseCheckoutLink(value, origin, "nexapay"), undefined, value);
  }
  assert.equal(
    parseCheckoutLink(`${origin}/pay/${ref}`, undefined, "nexapay"),
    undefined,
  );
});
