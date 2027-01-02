# AGENTS.md — @zarel-ai/cli (`zarel`)

Public, published CLI over `@zarel-ai/sdk` (commander). It depends only on published packages —
`@zarel-ai/sdk`, `@zarel-ai/audit-chain`, `@zarel-ai/audit-tsa`. It speaks to a tenant's runtime
and contract APIs, and to the tenant API as a client of it (`zarel platform`, under a platform API
key, over `client.platform`). What only the installation's own credential or an operator reaches is
deliberately not part of it.

## Faithful layer

A command maps to one SDK call: parse arguments, resolve auth, tenant and URL, call, format, map
errors. No multi-step orchestration — sequencing belongs in the user's script, an app, or an SDK
helper. **Exception:** offline verification (`zarel verify`, `src/lib/*-verifier.ts`, through `@zarel-ai/audit-chain` / `audit-tsa`) runs locally by design —
that is the point of a verifier a third party can run without trusting Zarel. **And** sign-in
(`zarel login` / `logout` / `whoami`, `device-login.ts`, `oidc.ts`): a device-code sign-in is a
conversation with the application's identity provider, not one API call.

## Shape

- `commands/` — one module or directory per resource, registered in `src/index.ts`.
- `auth.ts` / `config.ts` — where the application is: `ZAREL_TENANT`, `ZAREL_BASE_URL`,
  `ZAREL_CONTRACT_API_URL` (else derived by inserting `.admin.`); the environment wins over
  `~/.zarel/config.json`, which holds no credential and warns when others can read it.
  `resolveApplication()` derives both base URLs, the three resources (runtime origin, admin
  origin, `<runtime base>/runtime/mcp`) and the issuer (`identityHostOf`, the SDK's derivation).
- Credentials: per plane, `ZAREL_RUNTIME_API_KEY` / `ZAREL_CONTRACT_API_KEY` (handed to the SDK,
  which exchanges them) win over the stored login; otherwise `token-providers.ts` gives the SDK one
  provider per resource over `credentials.json` (refresh tokens only, per issuer, refreshes
  serialised per issuer because the provider rotates them). `config.ts` and `credentials.ts` write
  through the ONE owner-only routine, `owner-only-file.ts`. The pasted-token names are spelled only
  in `retired-credentials.ts`, which checks their presence and warns; QI-003
  (`tests/fitness/one-long-lived-secret.test.ts`) holds all of this.
- `zarel platform` (`commands/platform/`, `platform-client.ts`): its one credential is
  `ZAREL_PLATFORM_API_KEY`, environment only like the other keys; `ZAREL_PLATFORM_API_URL` /
  `platformBaseUrl` is never derived, `ZAREL_PLATFORM_IDENTITY_ORIGIN` / `platformIdentityOrigin`
  falls back to the application's issuer, and both pass `parsers/credential-url.ts` (https, no
  credentials) before any request. `tenants delete` asks through `confirm.ts`, the CLI's one typed
  confirmation: refused when the input is no terminal, and no flag skips it.
- `parsers/` input, `formatters/` (table | json | yaml), `printers/` output; defaults differ per
  command.
- `error-handler.ts` — `ZarelAuthError` / `ZarelTimeoutError` / `ZarelAPIError` → exit 1; commands
  set 2 for their own usage refusals.

## Testing

From `packages/cli`: `npm install`, then `npm test` (jest over `tests/`) and `npm run build`.
