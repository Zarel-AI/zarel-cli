# Changelog — `@zarel-ai/cli`

## 0.6.0 — unreleased

MINOR: before 1.0 a feature is a minor and a fix a patch. The CLI takes `@zarel-ai/sdk` `^0.11.0`, and the contract language changed with it
(see the SDK's changelog for 0.11.0). Four changes break what 0.5.0 did (below). `^0.6.0` is what takes them.

### Changed (breaking) — contract files use the flat contract language

`zarel contract spec apply`, `diff` and `dry-run` refuse a contract file written in the 0.5.0 form, and
`zarel contract spec snapshot` writes the new one. Rewrite the file:

- A grant in `authorization:` is `{ on, statements }`, and each statement is `{ actions: [...], fields?, transitions?, checks?, locales?,
  providers?, scope?, when? }`: every set is a list, `['*']` is every one, and a set left out is none.
- A field says `type`, `required`, `default`, `personal` and `model` (it was `field_type`, `is_required`, `default_value`, `is_personal`,
  `model_visibility`), and `immutable: true` where it had `binding: { kind: immutable }`.
- An event rule on a transition says `transition: status.open->closed` in place of `field`, `from` and `to`.
- An entity check's `on` is a list of names (`create`, `status.open->closed`, `update.amount`), its `limit` and `exclusive` keys sit in the check,
  and it has no `message`; a field's `compute` has no `cache`; a capability and an MCP tool have no `description` (write it in the language
  files).
- `timezone`, `default_currency` and the languages are one section, `regional` (`locales`, `timezone`, `default_currency`).

### Changed (breaking) — `--replaces timezone` is `--replaces regional`

The root sections `--replaces` (and the new `--adds`) take no longer include `timezone`: name `regional`.

### Changed (breaking) — `zarel contract assistant changeset` names the revision it acts on

`apply` and `discard` require `--revision <revision>`, the `revision` that `changeset get` shows (`apply` still requires `--base`): a changeset is
applied or discarded only as the content you were shown, and any other is refused `409 changeset_changed`. `label` requires `--revision` too, and
its four flags `--en-label`, `--en-text`, `--es-label` and `--es-text` are replaced by `--label <language=text>` and `--text <language=text>`,
each repeated once per language the changeset lists the check under:

```bash
zarel contract assistant changeset label <id> <entity> <check> --revision <revision> \
  --label en="Daily limit" --text en="Over the daily limit." \
  --label es="Tope diario" --text es="Supera el tope diario."
```

### Changed (breaking) — dates are UTC instants or bare days, and `state-machine events` is a page

- `--from` and `--to` on `audit list`, `receipts list`, `refusals`, `trace query` and `runtime state-machine events` take an instant in UTC ending
  in `Z` (`2026-06-01T00:00:00Z`) or a bare day (`2026-06-01`: `--from` is its start, `--to` its last millisecond, in UTC). An instant with an offset
  (`+02:00`) is now refused. A day that does not exist (`2026-02-30`) is refused before anything is sent. `--to` of `trace query` bounds when the
  trace started (it bounded when it ended).
- `zarel runtime state-machine events` answers newest first (it was oldest first) and one page of 50 where it answered every change. Its output is
  `{ count, events, next_cursor }`, each event names its `entity_name`, `record_id` and `field_name`. Use `--all` to get every page, or pass
  `next_cursor` back as `--cursor`.

### Added

- `zarel contract spec apply|diff|dry-run --adds <roots>`: a fragment written into the deployed contract with nothing removed (`all`, or a comma
  list of root sections), and `--replaces none` for a file that replaces nothing:
  `zarel contract spec apply ./fragment.yaml --replaces none --adds entities,authorization`.
- `zarel runtime state-machine events` takes `--record <id>` (with `--entity`), `--field <name>`, `--actor <name>`, `--from`, `--to`, `--limit`
  (1 to 500), `--cursor` and `--all`.
- `zarel imports snapshot <file>` also takes a package with the files a tenant's records hold (`*.snapshot.tar.gz`, as the SDK's
  `exportPackage` writes it): it is told from a JSON file by its bytes, not its name.
- `zarel receipts list --limit` is passed through, and the server now takes up to 500 (it clamped at 100). Its help text and the README say 1–500, as the server does, and the README shows `changeset label` with `--label` and `--text`.
- `zarel platform`: create and manage tenants from a terminal, as a client of the tenant API. It signs in with a **platform API key** only, read
  from `ZAREL_PLATFORM_API_KEY` (never an argument, never printed or written to a file; a `zarel login` sign-in is not a credential for it), and
  reaches the tenants its own tenant created. Its address is set once: `zarel config set platformBaseUrl https://platform.<zone>/v1`
  (or `ZAREL_PLATFORM_API_URL`), with `platformIdentityOrigin` (or `ZAREL_PLATFORM_IDENTITY_ORIGIN`) for the identity host the key is
  exchanged on when it is not your application's. Both must be `https`, except `localhost`.
  - `zarel platform tenants availability|create|show|status|owner-invitation|owner-invariant|api-calls|evidence-exports|storage|delete <tenant-name>`:
    whether a name is free; create a tenant with its owner (`--owner`, and the limits of what the owner may do: `--llm-provider`,
    `--embedding-provider`, `--no-llm-provider`, `--no-embedding-provider`, `--webhooks`); set it active or inactive and read it (`show`: its lifecycle state, `active` or `suspended` while it is inactive); invite the owner or reset their
    password (the code is delivered to the owner and never printed); whether the owner can still administer it; what it used of what its limits allow;
    and delete it. `delete` asks you to type the tenant's name at a terminal and cannot be skipped: input that is not a terminal is refused, and
    a deletion from a script goes through the SDK.
  - `zarel platform resource-limits set <tenant-name> <resource> --max-count <n|none>`: the limit in force is the answer; `none` removes it.
  - `zarel platform tenants evidence-exports <tenant-name>`: the evidence bundles the tenant exported this month, its limit and when the month starts again.
- A tenant's usage limit can cap how many evidence bundles it downloads in a month (`evidence_exports_per_month`, set with `zarel platform resource-limits`).
  Past the limit `zarel audit evidence` is refused with `429` `evidence_export_limit` until the month ends; a refused or failed download is not
  counted, and reading a chain's checkpoints is no export.
