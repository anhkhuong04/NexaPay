# NexPay Mobile

Follow the root AGENTS.md and ADR-005. Use Expo Router, React Native, strict TypeScript, native controls and NexPay semantic tokens. Android is the first verification platform.

Use the Mobile Auth OpenAPI contract and protect server state by actor. Keep credentials in Expo SecureStore. Never log passwords or tokens, and never use Web cookies to authenticate mobile requests. Refresh is single-flight. After an ambiguous refresh outcome, require sign-in before issuing another credentialed request.

Run from `mobile/`: `npm ci`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run export:android`. For the local development client use `npm run android` and `npm start` with the documented API origin. Run `npm run smoke:auth` against an isolated NexPay backend with PostgreSQL. Record device and development-build evidence separately.
