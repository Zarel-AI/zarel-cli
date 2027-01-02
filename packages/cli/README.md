# zarel — Zarel CLI

Command-line interface for [Zarel](https://zarel.ai), a platform for building AI agents.
What the agent can do and who authorizes it is in a contract, and an engine checks each action against it before it runs: code, not AI.
Built on [`@zarel-ai/sdk`](https://www.npmjs.com/package/@zarel-ai/sdk) and [`commander`](https://github.com/tj/commander.js).

## Installation

```bash
npm install -g @zarel-ai/cli
```

**The package is `@zarel-ai/cli`; the command is `zarel`.** Those are two different names and only
the first one appears in an install line — `bin` puts a `zarel` executable on your PATH regardless
of what the package is called, so every example below is what you actually type.

The unscoped name `zarel` is not available on npm: the registry refuses it as
*"too similar to existing packages babel, parcel"*, which is its typo-squatting guard and applies
to everyone rather than to this project. `npx @zarel-ai/cli` is the one place the scope shows.

## Quick Start

```bash
# Point the CLI at your application, and sign in (a browser confirms it)
zarel config set tenant my-application           # tenant name (application)
zarel login

# Conversation with the cognitive agent (a session is created first)
zarel runtime conversation session create --scope runtime --channel cli
zarel runtime conversation send "Show my open tickets" --session-key <session_key>

# Approve a pending approval request
zarel runtime approval-requests approve <id> --notes "Looks good"

# List entity records
zarel runtime records list tickets --format table

# See what publishing a YAML contract would change, then publish it
zarel contract spec diff ./contracts/support.yaml --replaces all          # markdown diff vs deployed
zarel contract spec apply ./contracts/support.yaml --replaces all

# Reproduce a past dispatch
zarel runtime trace get trc_01J4Z000000000000000000000
zarel runtime trace bundle trc_01J4Z000000000000000000000 --output incident.tar.gz
zarel verify ./incident.tar.gz --keys ./trust-keys.json

# Quantify the impact of a contract change before shipping it
zarel contract spec dry-run ./contracts/support.candidate.yaml --replaces all \
  --replay-window 30d --format markdown --watch

# Import tenant data
zarel runtime records bulk tickets --items '[{"data":{"title":"Bulk bug"}}]'
zarel runtime imports snapshot ./support.data.json
```

## Signing in

```bash
zarel login                  # device code: prints an address and a code, opens the browser
zarel login --no-browser     # only prints them
zarel whoami                 # who you are signed in as, and to which application
zarel logout                 # revokes the session at the provider, then removes it
zarel logout --all           # every application this machine is signed in to
```

`zarel login` signs you in to the configured application through its own identity provider
(`https://{host}.id.<zone>`, derived from the runtime host). You confirm in the browser, on the
provider's page, which names the CLI and the application. The CLI keeps ONLY the session's refresh
token, in `~/.zarel/credentials.json` (directory 0700, file 0600, one entry per application), and
refuses that file if other users can read it. Every command obtains a short-lived token for the
resource it calls — the runtime plane, the contract plane, the MCP server — keeps it in memory, and
renews it; a session the provider no longer honours says "sign in again" and nothing falls back.

### API keys (CI and other non-interactive use)

| Env Variable | Key | Plane |
| ------------ | --- | ----- |
| `ZAREL_RUNTIME_API_KEY` | `zrl_sk_…` | runtime |
| `ZAREL_CONTRACT_API_KEY` | `zrl_ck_…` | contract |
| `ZAREL_PLATFORM_API_KEY` | `zrl_pk_…` | the tenant API (`zarel platform`) |

The SDK exchanges the key for a 15-minute token itself and renews it. A key set for a plane takes
precedence over a sign-in for that plane. Keys are read from the environment only: no command takes
one as an argument, prints one or writes one to a file, and unsetting the variable removes it. The
runtime and contract keys are created on the application's Dashboard
(`https://{host}.admin.<base>`), under Admin › API keys; a platform key is issued by the
installation's administrator, to a tenant that creates tenants (see [The tenant API](#the-tenant-api)).

**Retired:** `ZAREL_RUNTIME_TOKEN`, `ZAREL_CONTRACT_TOKEN` and the `runtimeToken` / `contractToken`
config keys are no longer read. The CLI warns when one is set and `zarel config set` refuses them;
`zarel config delete runtimeToken` removes one an earlier version stored.

## Configuration

Config is stored in `~/.zarel/config.json` and holds no credential. Environment variables take precedence.

| Config Key | Env Variable | Description |
| ---------- | ------------ | ----------- |
| `tenant` | `ZAREL_TENANT` | Tenant name (application) |
| `baseUrl` | `ZAREL_BASE_URL` | Runtime API base URL override |
| `contractBaseUrl` | `ZAREL_CONTRACT_API_URL` | Contract API base URL override (auto-derived from `baseUrl` when absent) |
| `locale` | `ZAREL_LOCALE` | Default locale for labels/descriptions |
| `platformBaseUrl` | `ZAREL_PLATFORM_API_URL` | The tenant API's base URL (`https://platform.<zone>/v1`), for `zarel platform`. Never derived: it is the installation's, not a tenant's |
| `platformIdentityOrigin` | `ZAREL_PLATFORM_IDENTITY_ORIGIN` | The identity host a platform key is exchanged on (`https://{tenant}.id.<zone>`). The configured application's when absent |
| — | `ZAREL_API_VERSION` | Sends `X-Zarel-Api-Version: <value>` on every request (opt-in) |
| — | `ZAREL_DEBUG` | When set, logs each HTTP request/response (and retries) to **stderr** |

```bash
zarel config set <key> <value>
zarel config get <key>
zarel config delete <key>
zarel config list
```

### Debugging requests

Every request automatically carries a `User-Agent: @zarel-ai/sdk/<version>` header
and honours a server `Retry-After` on `429`/`503` — no flags needed. To see the
HTTP traffic, pass the global `--debug` flag (or set `ZAREL_DEBUG=1`); each attempt
is logged to stderr, so stdout stays clean for piping command output:

```bash
zarel --debug runtime records list plans
# → GET https://my-application.zarel.ai/v1/runtime/records/plans (attempt 0)
# ← 200 https://my-application.zarel.ai/v1/runtime/records/plans (attempt 0)
```

## Commands

Commands are organized by plane: `zarel runtime <resource> <verb>`,
`zarel contract <resource> <verb>` and, for a client of the tenant API,
`zarel platform <resource> <verb>`. Top-level commands that are plane-independent:
`config`, `trust-keys`, `verify`, `audit`, `receipts`, `refusals`.

### The tenant API

`zarel platform` creates and manages tenants, as a client of the tenant API (`client.platform` of
`@zarel-ai/sdk`). Its only credential is a **platform API key**: it reaches the tenants its own
tenant created and no others, and it can be revoked. A sign-in (`zarel login`) is not a credential
for these commands.

```bash
# The key, from the environment only. The tenant API's address is the installation's; the key is
# exchanged on the identity host of the tenant that holds it (the configured application's).
read -rs ZAREL_PLATFORM_API_KEY && export ZAREL_PLATFORM_API_KEY   # typed or pasted unseen; or from your secret store
zarel config set tenant acme
zarel config set platformBaseUrl https://platform.zarel.ai/v1

# Is the name free, then create the tenant with its owner. It is inactive until its status is set.
# --llm-provider / --embedding-provider bound the providers the owner may set a credential for
# (every provider when absent, none with --no-llm-provider / --no-embedding-provider); --webhooks
# lets the owner manage event subscriptions.
zarel platform tenants availability acme-shop
zarel platform tenants create acme-shop --owner ana --llm-provider anthropic gemini --webhooks
zarel platform tenants status acme-shop active

# The tenant and its lifecycle state: active, or suspended while its status is inactive.
# A deleted tenant answers 404, as one that does not exist.
zarel platform tenants show acme-shop

# Invite the owner (or reset their password). The code is delivered to the owner, never printed.
zarel platform tenants owner-invitation acme-shop --owner ana --ttl-seconds 3600

# Whether its owner can still administer it, and what it used of what its limits allow
zarel platform tenants owner-invariant acme-shop
zarel platform tenants api-calls acme-shop
zarel platform tenants evidence-exports acme-shop
zarel platform tenants storage acme-shop

# Set a limit (`none` is unlimited); the answer is the limit in force
zarel platform resource-limits set acme-shop records --max-count 10000
zarel platform resource-limits set acme-shop api_calls_per_day --max-count none

# Delete it. You are asked to type the tenant's name at a terminal: it cannot be undone, and no
# tenant can be created under the name again. No option skips the question, and input that is
# not a terminal is refused; a pipeline deletes through the SDK.
zarel platform tenants delete acme-shop
```

Both addresses must be `https` (plain `http` is taken only for `localhost`) and carry no credentials.
A refused key (`401`) may be revoked, or exchanged on an identity host that is not its tenant's; a
tenant the key's tenant did not create answers `404`. What only the installation's own credential or
an operator reaches — listing every tenant, issuing a platform key, replaying a job — has no
command here.

### Conversation

```bash
# A send needs a session: `--session-key` is required, and a send without one is
# refused before a request is made.
zarel runtime conversation send "What are my pending tasks?" --session-key <session_key>
zarel runtime conversation clear

# Explicit conversation sessions (no lazy create) + per-turn LLM override
zarel runtime conversation session create --scope runtime --channel cli --service gemini-flash
zarel runtime conversation session get <session_key>
zarel runtime conversation session close <session_key>

zarel runtime conversation send "Approve ticket #42" \
  --session-key <session_key> \
  --llm-service claude-sonnet      # optional per-turn override

zarel runtime conversation sessions --limit 10 --channel api
zarel runtime conversation show <session_key>
zarel runtime conversation actions <session_key>
```

### Contract assistant

Conversational contract authoring on the contract plane. The conversation stages edits
into a single changeset; `changeset apply` is the **only** mutation and REQUIRES
`--base`, the changeset's `base` as `changeset get` shows it (deliberate out-of-band consent
over a known base), and `--revision`, its `revision` as `changeset get` shows it: a changeset is
applied, relabelled or discarded only as the content you were shown, and any other is refused
`409 changeset_changed` with nothing written. `changeset get` answers both.

```bash
zarel contract assistant session create --llm-service primary
zarel contract assistant conversation send --session <key> --message "add an optional tier field to clients"
zarel contract assistant changeset get <changeset_id>          # status, base, revision, diff, YAML
zarel contract assistant changeset apply <changeset_id> --base <base> --revision <revision> \
  [--force]                                                    # one version bump
zarel contract assistant changeset label <changeset_id> <entity> <check> --revision <revision> \
  --label <language=text> --text <language=text>               # a staged check's words, once per language (repeat both)
zarel contract assistant changeset discard <changeset_id> --revision <revision>
```


### LLM service catalog

```bash
# Inspect the catalog you're authorized to use (actor-filtered; --scope required)
zarel runtime llm-service list --scope runtime
zarel runtime llm-service get gemini-flash --scope runtime
```

### LLM credentials (write-only on the wire)

```bash
# Set / rotate a credential — api_key is read from STDIN (TTY refused)
echo -n "$GEMINI_API_KEY" | zarel runtime llm-credential set gemini-flash --api-key-stdin

# Inspect masked metadata (credential_masked = "••••" + the key's last 4 characters; never plaintext).
# `list` names every declared service, with its provider and `credential_masked: null` when it has no key.
zarel runtime llm-credential list
zarel runtime llm-credential get gemini-flash

# Remove (refused while sessions pinned to that service are active)
zarel runtime llm-credential unset gemini-flash
```

### Embedding credentials (write-only on the wire)

Keyed per `(tenant, declared service)`: `<name>` is the name of an embedding service the
tenant's contract declares, and the provider that declaration names decides which STDIN flag
applies. The secret is read from STDIN only (no flag).

```bash
# A service declared on an apiKey provider (gemini / openai / anthropic-via-Voyage)
echo -n "$OPENAI_API_KEY" | zarel runtime embedding-credential set openai --api-key-stdin

# A service declared on Amazon Bedrock — AWS credential JSON on STDIN
echo -n '{"accessKeyId":"AKIA…","secretAccessKey":"…","region":"us-east-1"}' \
  | zarel runtime embedding-credential set bedrock --aws-stdin

# Inspect masked metadata (credential_masked = "••••<fingerprint>"; never the secret)
zarel runtime embedding-credential list
zarel runtime embedding-credential get openai

# Remove (the stored secret is wiped)
zarel runtime embedding-credential unset openai
```

### LLM authorization

The one authorization family the CLI manages directly. `--action` accepts only
`use` (the sole action in the `llm/services` family);
`--scope` names the plane the grant applies to, so a grant may be held on the
`contract` scope, the `runtime` scope, or both.

```bash
zarel contract auth-llm-service list --scope runtime --service gemini-flash
zarel contract auth-llm-service set --scope runtime --service gemini-flash --role customer --action use
zarel contract auth-llm-service unset --scope runtime --service gemini-flash --role customer --action use
```

> **Other authorization grants are not managed from the CLI.** The full
> path-addressed surface — config sections, `records/{entity}`, `flows/{flow}` —
> is reachable through `client.contract.authorization.*` in the SDK, the
> dashboard, or the YAML contract. Only this LLM-service family has a CLI
> command.

### Tools

```bash
zarel runtime tools list                          # Discover available tools
zarel runtime tools mcp list --format json        # List raw MCP tools
zarel runtime tools call create_tickets -p title="Bug report" -p priority=high
```

### MCP transport

Send one MCP JSON-RPC message to the tenant's MCP transport (`POST /runtime/mcp`)
and print the response. The message is read from `--message` or stdin.

```bash
zarel runtime mcp call --message '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' | zarel runtime mcp call
```

### Records

```bash
zarel runtime records list tickets --limit 10 --format table
zarel runtime records list tickets --all --format json   # auto-paginate every page (--limit = page size)
zarel runtime records get tickets 42
zarel runtime records create tickets --data '{"title": "New bug", "priority": "high"}'
zarel runtime records bulk tickets --items '[{"data":{"title":"Bulk bug"}}]' --mode best_effort
zarel runtime records update tickets 42 --data '{"status": "resolved"}'
zarel runtime records delete tickets 42
```

### Events

`events tail` streams live tenant events (Server-Sent Events over
`GET /runtime/events/stream`) to the terminal — one event per line. It buffers
between the stream and the printer in a bounded ring (`--buffer-size`, default
1024); if you fall behind, the oldest events drop and a count is reported on
stderr. Press Ctrl-C to stop (the stream is torn down cleanly). A conversation's
turns are shown only for your own sessions. The other subcommands manage webhook
subscriptions.

```bash
zarel runtime events tail                                   # stream live events until Ctrl-C
zarel runtime events tail --buffer-size 256 --format table  # bounded buffer; tabular output
zarel runtime events tail --last-event-id evt-42            # say where you stopped; the server replays nothing
zarel runtime events tail --no-reconnect                    # stop on a transient disconnect

zarel runtime events subscribe -e environment.requested -u https://example.com/hook
zarel runtime events list --format table
zarel runtime events delete <subscriptionId>
```

### State machine

```bash
# List state-machine events (filter by entity OR instance, exactly one selector required)
zarel runtime state-machine events --entity tickets
zarel runtime state-machine events --instance <uuid>
# One record's history, newest first: narrow by record, field, actor and dates; a page at a time, or every page with --all
zarel runtime state-machine events --entity tickets --record 7 --from 2026-12-01T00:00:00Z --limit 20
zarel runtime state-machine events --entity tickets --all

# Approval requests — pending list + resolution
zarel runtime approval-requests pending --role credit_analyst
zarel runtime approval-requests approve <id> --notes "Looks good"
zarel runtime approval-requests reject <id> --notes "Insufficient justification"
# A request is a transition, or a write a headless flow held for a human (kind: write);
# approving a held write whose record changed fails with approval_request_superseded
```

A request past its deadline (`expires_at`, from the `approval.timeout_seconds`) cannot be approved
or rejected: the command fails with `approval_request_expired`, and the request is `expired`.

### Actions

```bash
# Dispatch a YAML-declared action (entity-level — no record_id)
zarel runtime actions dispatch bulk_close_pending

# Dispatch a record-scoped action with payload
zarel runtime actions dispatch cancel_booking --record-id 42 \
  --payload '{"reason": "billing dispute"}'

# Carried out once: dispatched again under this key, it writes nothing (64 lowercase hex characters)
zarel runtime actions dispatch place_order --payload '{"cart_id": 7}' \
  --idempotency-key "$(printf 'cart-7' | sha256sum | cut -d' ' -f1)"
```

### State machine replay

```bash
# Replay a state-machine instance against a new policy config
zarel runtime state-machine replay --instance <uuid> --config '{"field":"status","initial":"requested","transitions":[]}'
```

### Role assignments

```bash
zarel runtime role-assignments list
zarel runtime role-assignments create --user alice --role credit_analyst
zarel runtime role-assignments delete alice credit_analyst
```

### Entities

```bash
zarel contract entities list
zarel contract entities get tickets --format json
zarel contract entities create --name tasks --data '{"description": "Task entity"}'
zarel runtime entities recompute orders
```

### Spec (contract document)

`zarel contract spec apply` publishes a contract in one of two modes, `upsert` (the default) or
`replace`, with optional optimistic concurrency via `--expected-base`: the deployed base, one
token over the version, its labels and every row a document declares, so a publication that
moved any of them since the diff refuses the apply.
`zarel contract spec diff` emits a Markdown diff vs the deployed spec — exit
code 1 on differences per `git diff` convention so CI can gate on it.

```bash
# Read-only diff vs deployed spec (markdown default; JSON via --format json)
zarel contract spec diff ./contract.yaml --replaces all

# Publish with optimistic concurrency, over the base the diff you reviewed was read against: its
# JSON carries `base`, and `--base-only` prints only that of a preview
zarel contract spec diff ./contract.yaml --replaces all --format json > reviewed.json
zarel contract spec apply ./contract.yaml \
  --replaces all \
  --expected-base "$(jq -r .base reviewed.json)"

# Plan as ceiling: grants exceeding the plan envelope are
# STRIPPED (reported in stripped_grants[] + audited). When more than the
# server's threshold would be stripped the publish/apply fails 422 unless forced:
zarel contract spec apply ./contract.yaml --replaces entities,flows --force

# Add a fragment, a document made only of what it adds: `--adds` names its sections, and nothing deployed is
# replaced (`diff` and `dry-run` take the same two options)
zarel contract spec apply ./fragment.yaml --replaces none --adds entities,authorization

# Print the deployed contract snapshot
zarel contract spec snapshot --format yaml --output deployed.yaml
```

### Authorization introspection

```bash
# Effective authorizations of the authenticated actor: roles (+ implicit
# `self`), manageable contract sections, runtime grants, and
# per-entity record permissions — computed by the same rules that
# enforce them. Self-scoped: no actor parameter exists.
zarel runtime authorizations effective
```

### Trace observability

Every conversation turn and action dispatch mints a `trace_id` (`trc_<26-char
ULID>`). Only the trace's originator and superusers can see a
trace; everyone else sees a 404
indistinguishable from a genuine miss.

```bash
# Full chronology of one dispatch
zarel runtime trace get trc_01J4Z000000000000000000000

# Paginated query with filters
zarel runtime trace query --flow refund_request --outcome refused \
  --from 2026-04-01 --to 2026-04-30 --limit 50

# Auto-paginate every page across cursors (--limit = page size)
zarel runtime trace query --outcome refused --all --format json
```

### Trace replay and signed bundles

```bash
# Re-run the deterministic governance stages — against the spec the trace ran
# under, or with --against-current-spec against the deployed one.
# Exit 1 on any divergence — useful in CI as a regression gate.
zarel runtime trace replay trc_01J4Z000000000000000000000 --against-current-spec

# Export a signed evidence bundle (Ed25519 over canonical JSON).
zarel runtime trace bundle trc_01J4Z000000000000000000000 --output incident.tar.gz

# Fetch the public trust-keys manifest for offline verification
zarel trust-keys fetch acme.example --output ./trust-keys.json

# Verify a bundle without runtime access (signature + content hashes
# + optional replay attestation reproduction)
zarel verify ./incident.tar.gz --keys ./trust-keys.json
```

### Audit tamper-evidence bundles

`zarel verify` also verifies **audit evidence bundles** — a tenant's event-log
cryptographic hash-chain plus its signed checkpoints. It auto-detects an audit
bundle (the presence of `events.json`), recomputes the chain from the raw event
content, validates the checkpoint signatures against the published trust keys,
and reports any tampering at the exact sequence position. No runtime access is
needed — only the bundle and the operator's trust-keys manifest. Each key in the
manifest declares the one thing it may attest: a `checkpoint` key verifies
checkpoints, a `bundle` key verifies the bundle's manifest signature, and a key
with no declared purpose is refused for both.

**External timestamp anchoring.** When the bundle carries
`anchors.json` (RFC 3161 TSA anchors over the checkpoints' Merkle roots), pass
`--tsa-roots <pinned-roots.pem>` to *also* verify anchoring offline. The verifier
rebuilds each anchored checkpoint's Merkle root, checks it against the
TSA-signed token (which must chain to a **pinned** root — never the OS trust
store), and reports the **anchored range vs. the un-anchored tail** with a
freshness note. The honest boundary: this proves **anti-backdating**
(checkpoints provably existed before the TSA-attested time) — *not*
unconditional anti-rewrite, content veracity, non-equivocation, or revocation.
Two options check more: `--witness-policy <path>` verifies transparency-log non-equivocation
against a named witness policy, and `--revocation strict` requires every anchored or renewal token
to carry a positive non-revocation proof (the default, `lenient`, reports what it could not prove).
Omitting `--tsa-roots` leaves the chain verdict unchanged and reports anchoring
as *"present but NOT verified"* (never silently anchored); a tampered anchor
exits non-zero.

```bash
# Pull an evidence bundle for one of a tenant's nine hash-chains
# (state_machine | flows | channels | confirmations | approval_requests | budgets |
#  decisions | publications | payments; `budgets` is every turn a `hard` conversation
#  ceiling refused, `decisions` every verdict and its outcome, `publications` every
#  publication of the contract and who approved it, `payments` every request made of
#  a payment provider and how it was settled)
# (gated by `read` on `audit/traces`; → GET /runtime/audit/{log}/evidence, SDK
#  `client.runtime.audit.evidence('state_machine')`).
zarel audit evidence state_machine --output audit-evidence.tar.gz

# Bound a large log with an inclusive seq range (--from/--to). The server
# refuses an over-cap request with HTTP 413; narrow it with these flags.
zarel audit evidence flows --from 1 --to 50000 --output audit-evidence.tar.gz

# Each bundle downloaded is one evidence export of the tenant in the UTC month.
# Where its usage limit caps them, an export past the limit is refused with HTTP 429
# `evidence_export_limit` until the month ends; a refused or failed download is
# not counted, and `zarel audit checkpoints` is no export.

# Verify offline. --keys is a trust-keys manifest JSON; --tsa-roots (optional) is
# a PEM of pinned RFC 3161 TSA roots to also verify external anchoring.
zarel verify ./audit-evidence.tar.gz --keys ./trust-keys.json --tsa-roots ./tsa-roots.pem

#   ✓ Audit chain ... verified and attested.    (a checkpoint signs up to the last event) → exit 0
#   ✓ ... verified; attested only up to seq N   (and "Not attested: seq N+1..M")         → exit 0
#   ⚠ ... internally consistent but UNATTESTED  (no checkpoint signs any of it)          → exit 1
#   ✗ Audit chain verification FAILED           (e.g. "seq 42: event_hash_mismatch")     → exit 1
#   ✓ Anchored by an independent TSA through <genTime> ...  (with --tsa-roots)
#   ✗ Anchoring verification FAILED             (tampered anchor/token/path)            → exit 1
```

**What decided each event.** Every event cites the version of the contract that decided it. The
bundle carries the canonical bytes of each version cited (`versions.json`) and the tenant's
`publications` chain with its checkpoints (`publications/`), which records each version going
live and who approved it. `zarel verify` recomputes every version's SHA-256 from its bytes,
verifies the publications chain on its own checkpoints — as the bundle's tenant's `publications`
chain — and believes only what a checkpoint signs: an approval appended after the last checkpoint
approves nothing until one signs it (`publication_unattested`). It then joins the two: for each version, the
events that ran under it and how it went live — approved section by section (who, in which role,
four-eyes or as the only approver) or published without approval. A version whose bytes do not
match, a cited version the bundle does not carry or no publication made live, and an approval a
publication names that the chain does not record, each fail at its position (exit 1). On the
`decisions` chain, every admitted verdict with no recorded outcome is listed as open.

```bash
#   Decisions: 1 contract version(s) cited, 1 resolved offline to their bytes.
#     4f0c1a2b3c4d — 412 event(s) from seq 1
#       approved (timezone: bea as approver, four-eyes), proposed by ann, publications seq 3
#     Publications chain attested seq 1..3.
#   ✗ events seq 7: version_not_published (9a8b7c6d5e4f)                                  → exit 1
```

**What nothing else wrote.** A bundle also carries the segment of the deployment's `custody` chain
that covers its interval (`custody/`): the observations of who may do what in the database, and the
comparisons of the live contract tables with the version in force. `zarel verify` recomputes that chain,
checks its checkpoints against the deployment's published key of purpose `custody` (a tenant checkpoint
key attests none of it), and replays the observations: two observations of one applied bootstrap that
differ are drift in the interval, named to its section. A segment whose chain, signature or replay does
not verify fails the bundle (exit 1). The chain names no tenant: a comparison that found tables moved with
no publication names the tenant by an opaque reference, and the bundle carries the reference of its own
tenant only (`custody/reference.json`), so a comparison that names it is printed and does not fail the
bundle: it is a fact the deployment recorded.

```bash
#   Custody: 14 observation(s) and 14 comparison(s) of the contract tables, seq 120..147 attested by 3 checkpoint(s) of the custody key.
#     No comparison named this tenant: its contract tables moved with no publication at none of the 14 instants compared.
#   ✗ Custody drift between observations 1f2e3d4c and 5a6b7c8d with no bootstrap between: acl   → exit 1
```

### Checking a bundle against heads published earlier

A tenant can publish its chains' signed heads to `public` (its contract grants `read` on `audit/checkpoints`
to `public`). Anyone can then pin them, with no account, through the tenant's anonymous session —
and a bundle exported later over a rewritten chain cannot match them, even when the bundle's own
checkpoints were re-signed over the rewrite.

```bash
# Pin the published heads (every page; no events, no actors).
ZAREL_TENANT=my-company zarel audit checkpoints state_machine --anonymous -o checkpoints.json

# Later: the bundle must agree with every published head inside its range.
zarel verify ./audit-evidence.tar.gz --keys ./trust-keys.json --checkpoints ./checkpoints.json
#   ✓ Agrees with 3 published head(s); 1 published head(s) fall outside this bundle.   → exit 0
#   ✗ Published heads verification FAILED: seq 42: published_head_mismatch            → exit 1
```

It also fails when a published head was signed by a key that is not a `checkpoint` key, when the
published run is broken, when the bundle carries an event past a published terminal checkpoint,
and when no published head falls inside the bundle (nothing was checked). Each published page's TSA
anchoring is verified the same way a bundle's is, with `--tsa-roots`.

### Coverage

`zarel audit coverage --from <instant> --to <instant> [--anonymous]` reads the tenant's coverage
report over a window of at most 31 days (`--to` is exclusive): for each table the report lists
(`tables[]`), how many writes it recorded and how many a hash-chain event of the same transaction
attests, then the totals. It needs `read` on `audit/coverage`; `--anonymous` reads it with no account where
the tenant grants it to `public`.

### Audit log listing

`zarel audit list <log>` browses the entries of a tenant's privacy-preserving audit
logs — `binding_violations` (blocked field-binding parameter-injection
attempts) or `topic_refusals` (blocked regulatory-boundary refusals).
Newest-first, cursor-paginated, gated by `read` on `audit/traces` (an unauthorized actor or an unknown log
gets an opaque 404). Each entry exposes only a SHA-256 hash + a deterministic
PII-mask of the offending value — never the raw value (the server never keeps it).
Wraps `client.runtime.audit.list(log, params)` (→ `GET /runtime/audit/{log}`).

Distinct from `audit evidence <log>` above: that downloads a signed
tamper-evidence bundle for an **event hash-chain** (`state_machine` | `flows` |
`channels` | `confirmations` | `approval_requests` | `budgets`);
this lists the two **privacy-preserving audit logs** (`binding_violations` | `topic_refusals`).

```bash
# Blocked binding violations, filtered (newest first):
zarel audit list binding_violations --entity Account --binding-mode immutable

# Blocked topic refusals, filtered:
zarel audit list topic_refusals --category investment_advice --reason matched

# Shared filters + pagination + output format:
#   --from/--to <instant>   inclusive created_at bounds: an instant in UTC, or a bare day (its start, its last millisecond)
#   --limit <n>             page size (1–500, default 50)
#   --cursor <opaque>       continuation cursor from a previous page
#   --all                   auto-paginate across cursors (--limit = page size)
#   -f, --format <fmt>      table (default) | json | yaml
zarel audit list topic_refusals --from 2026-06-01 --all --format json
```

### Receipts

`zarel receipts list` lists the authenticated caller's **own** governance receipts: every
refusal, binding violation and validation violation recorded against them, normalized into
one shape (`id`, `signal`, `created_at`, `trace_id`, `proof`, `detail`). It is always scoped
to the caller, so it needs no grant on `audit/traces`; `audit list` above is the tenant-wide view
for operators. A receipt's `proof` carries a SHA-256 hash and a masked form of the offending
input and, where recorded, the contract version it was judged under, never the raw value.
Newest-first, cursor-paginated. Wraps `client.runtime.receipts.list(params)`
(→ `GET /runtime/receipts`).

```bash
# Every receipt of mine (newest first):
zarel receipts list

# One signal (refusal | binding_violation | validation_violation):
zarel receipts list --signal refusal

# The receipts of one conversation or request:
zarel receipts list --trace-id 3f2b0c1e-…

# Filters + pagination + output format:
#   --from/--to <instant>   inclusive created_at bounds: an instant in UTC, or a bare day (its start, its last millisecond)
#   --limit <n>             page size (1–500, default 50)
#   --cursor <opaque>       continuation cursor from a previous page
#   --all                   auto-paginate across cursors (--limit = page size)
#   -f, --format <fmt>      table (default) | json | yaml
zarel receipts list --from 2026-06-01 --all --format json
```

### Refusals and the cases of a contract change

`zarel refusals list` answers what the tenant's contract refused and what the agent could not do, grouped by cause, with
a count and up to five examples that name their trace, never a message (needs `read` on `audit/traces`). A refused write whose
proposed values are still kept (`markable`) can be marked with what is expected of it (needs `update` on `audit/refusals`):
every later proposal of the contract is run against the marked cases, and cannot be approved until that run finishes.

```bash
zarel refusals list --from 2026-12-01T00:00:00Z --format json
zarel refusals mark <verdict-id> --expect should-pass        # or rightly-refused
zarel refusals cases
zarel refusals unmark <verdict-id>
```

### Dry-run quantification

Async replay of historical traffic against a proposed spec.
The number of dry-runs a tenant may run at once is capped; cancelling one frees its slot.

```bash
# Submit + watch (polls until terminal)
zarel contract spec dry-run ./contracts/support.candidate.yaml --replaces all \
  --replay-window 30d --format markdown --watch

# Or submit, then poll separately
zarel contract spec dry-run ./contracts/support.candidate.yaml --replaces all --replay-window 7d
zarel contract spec dry-run-report rep_<id>
zarel contract spec dry-run-cancel rep_<id>      # frees the slot
```

### Imports

```bash
zarel runtime imports snapshot ./tenant.data.json
zarel runtime imports snapshot ./tenant.data.json --mode restore --validation-mode collect-errors
```

## Output Formats

Commands that print a result take `-f, --format`:

- **`table`** — Human-readable columnar output
- **`json`** — Machine-readable JSON
- **`yaml`** — YAML-style output

The default differs per command (`--help` shows it): most lists default to `table`, most single-record
reads and writes to `json`. `contract spec diff`, `dry-run` and `dry-run-report` take `markdown`
or `json` instead.

Output carries no ANSI color, so it pipes cleanly.

## Exit Codes

| Code | Meaning |
| ---- | ------- |
| `0`  | Success |
| `1`  | An API or network error, an invalid argument or option, or a failed check: `verify` found a problem, `contract spec diff` found differences, `runtime trace replay` diverged, or a watched dry-run failed |
| `2`  | A usage error a command detects itself (e.g. `config` with an unknown key, or `state-machine events` without exactly one of `--entity` / `--instance`) |

## Development

```bash
# Run tests
npm test

# Build
npm run build
```

## License

MIT
