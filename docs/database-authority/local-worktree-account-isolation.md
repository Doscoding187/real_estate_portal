# Local Worktree Database Account Isolation

**Status:** Implements a digest-bound local role provisioner, plan, inventory, and credential-resolution contract. No MySQL account or grant operation has been executed by this change.
**Authority:** Database Authority v3; this document does not authorize account provisioning, grant changes, migration application, or disposal.

## Identity and credential selection

Each registered local worktree identity is bound to its Authority `ownershipKey`, exact `mysql://127.0.0.1:3307/<database>` target, and role. The account name is a SHA-256-derived identifier with a role prefix (`plrt_`, `plmg_`, or `plro_`) and a version suffix. The credential record also binds the canonical worktree path and Git common-directory fingerprint. A missing or mismatched profile, role pointer, or credential file is a hard refusal; local resolution never falls back to `listify_app`.

| Role | Selected for | Scope in the reviewed plan |
| --- | --- | --- |
| Runtime | Runtime, worker, and browser-verification connections | Table-scoped app grants for 227 canonical tables; apply only after the expected migration head; migration control ledgers are excluded. |
| Migration | Migration apply and test-fixture operations | Exact table-scoped privileges derived from the 201 migration files, including the two migration ledgers. The plan contains no schema-wide DDL grants. |
| Read-only | Migration planning, verification, readiness, diagnostics, and read-only connections | One target-schema `SELECT` grant, so planning works before application tables and migration ledgers exist. No write privileges. |

## Read-only identity preflight

`db:authority:identity:preflight` is a separate diagnostic for reviewing a registered worktree target before account provisioning. It reuses the existing `database-identity-inventory` authorization (`lifecycle-admin`, exact local worktree owner) and the root-socket inventory connection. The CLI derives the only allowed target from the current registered checkout's ownership key and path-derived database, then requires the supplied `--database`, `--ownership-key`, `--target-fingerprint`, and `--target-fingerprint-hash` values to match. These values cannot select an arbitrary target or fall back to the shared `listify_local` database. The matching private worktree ownership profile must exist and match before the socket is opened.

The diagnostic reports schema existence and counts for base tables, views, procedures, functions, triggers, and events; collisions for the three planned account names across account, privilege, proxy, role, default-role, and process metadata; the full relevant proxy grant fields; `SELECT VERSION()`; supported proxy/authentication variables; and loaded authentication-plugin metadata. It reports the standard `root@localhost` delegation row for `''@''` separately from proxy mappings for planned accounts; MySQL documents that row as the initial root account's proxy-administration capability ([Proxy Users](https://dev.mysql.com/doc/refman/8.0/en/proxy-users.html)). A missing schema is a conflict, not an empty schema. Each check is marked `verified`, `unverified`, or `conflicting`, and the report always contains `executionAuthority: none`.

The command is isolated from the provisioning CLI entry point. It has no provisioning import or database mutation path. Its connection wrapper accepts only fixed inventory SELECT statements and one fixed `SHOW GLOBAL VARIABLES` statement. It does not emit credential values, authentication hashes, process SQL text, environment contents, or private credential paths. SQL failures are reported as unverified without forwarding server error text.

Example (all values must match the current registered worktree and profile exactly):

```sh
pnpm db:authority:identity:preflight \
  --database=listify_wt_example_0123456789ab \
  --ownership-key=0123456789abcdef01234567 \
  --target-fingerprint=mysql://127.0.0.1:3307/listify_wt_example_0123456789ab \
  --target-fingerprint-hash=<sha256-of-target-fingerprint>
```

This command neither provisions accounts or grants nor authorizes provisioning. Review of its implementation and test evidence is required before running it against the live Authority server.

The local Authority test runner receives separate runtime and migration URLs from their active private role records. `.env.test` no longer overrides the target selected by the Authority parent. Test setup logs only the database target, without the account name or password. Isolated GitHub Actions credentials continue to use their separate, existing role URL channel. Hosted protected-target and B08 paths are unchanged.

## Local role provisioning

`db:authority:identity:provision` is the only local executor for these roles. It requires the explicit lifecycle-admin channel, an exact target acknowledgement, a currently registered worktree profile, the exact path-derived database, and the digest from a newly generated `identity:plan`. The operation policy admits only `disposable-worktree`; it refuses `listify_local`, test databases, remote targets, staging, and production. Before creating an account, it checks that the selected server is MySQL 8.0.18 or newer, the minimum version documented for server-generated random passwords.

Provisioning is split into two independently reviewed phases:

1. `--phase=pre-migration` requires an empty target schema and no matching MySQL users, grants, role/proxy links, live sessions, or private credential references. It creates only the migration and read-only accounts, applies their exact plan grants, verifies `CURRENT_USER()`, `DATABASE()`, and each account's complete grant set through a role login, then stores and activates the generated credentials in the private local store. The runtime account is not created yet.
2. `--phase=post-migration` requires the two earlier role credentials to remain valid, all 201 migration filenames/checksums to match the manifest through `0200_services_provider_credentials.sql`, no non-succeeded migration attempts, and physical schema congruency with the canonical model. It then creates and verifies the runtime account and its table-scoped grants, stores the generated password privately, and activates the runtime pointer.

Both phases require the reviewed `planDigest` and exact-target acknowledgement. A failed step stops without automatic account deletion, grant revocation, password rotation, retry, or migration. Partial state must be inspected with `identity:inventory` before any retry. The CLI output contains account names and digests only; it does not emit generated passwords or credential URLs. The provisioner uses MySQL's `IDENTIFIED BY RANDOM PASSWORD` result set and stores the returned secret immediately in the private configuration directory ([MySQL random password result set](https://dev.mysql.com/doc/refman/8.0/en/password-management.html)).

This code does not authorize either provisioning phase by itself. Each invocation that creates accounts/grants or writes private credential files requires Edward's separate approval for the exact target, phase, plan digest, and expected impact. The prepared primary database has not been inspected or changed by this implementation.

## Clean-main read-only boundary

Operation policy permits read-only connections and migration plans for `clean-main-local`, but the context resolver previously rejected them before the policy could authorize them. The resolver now permits only the dedicated `read-only` role for clean main at the current `origin/main`. It binds the credential to that checkout's ownership identity and the exact `listify_local` target. Runtime, migration-apply, seed, and other writer roles remain refused. There is no fallback to `listify_app`; without an explicitly provisioned, matching read-only credential the connection fails closed. No such credential was created, and `listify_local` remains quarantined from writes.

Reference, foundation, demo, and scenario seed operations use the runtime role. The test-fixture operation remains on the migration role because the Authority test harness creates and drops fixture schemas and needs both its migration and runtime child connections.

## Plan-binding reconciliation for equivalent existing roles

`db:authority:identity:reconcile-plan` is the only local executor for
reconciling active credential plan-binding metadata after a source-only
canonical model or authority-source change. It requires the explicit
`--credential=lifecycle-admin` channel, the current canonical `--plan-digest`,
and the exact target `--ack`. The previous plan digest is read only from the
private active credential record and pointer; no CLI option accepts a
replacement previous digest.

Before writing metadata, the command verifies the exact target/ownership,
current manifest head and physical schema congruency, active account names and
component roles, live login and exact grant set, and authentication/account
restrictions (plugin, lock/expiry, proxy, role and global-grant absence).
Reconciliation is allowed only when the active role's effective grant plan
digest is identical to the current canonical plan. It updates only
`rolePlanDigest` (and the equal `grantPlanDigest`) in the active record and
pointer using atomic per-file replacement; passwords, account identities and
database grants are never changed. A record-updated/pointer-pending state is
recoverable by re-running the command; inconsistent or malformed evidence
fails closed. Repeated invocation is a verified no-op. Account/privilege
changes remain outside this operation.

## Local secret storage and rotation

Credential records are stored under `~/.config/property-listify/local-worktree-identities/<ownership-key>/<target-hash>/`. The identity storage root, ownership directory, and target directory must each be current-user-owned, non-symlink `0700` directories. Credential and active-pointer files must be current-user-owned, non-symlink `0600` files created exclusively. Newly provisioned records also persist both the complete reviewed role-plan digest and the role-specific grant digest; activation and the read-only inventory check those digests against the exact grant evidence. Existing version-one records remain readable for compatibility, but cannot claim a plan digest they never stored. The storage API is intended to receive only a password returned by MySQL's random-password creation result; the executor enforces that handoff. Neither plans nor inventories contain password values or complete credential URLs.

Rotation stages a new version and derived account. The active pointer moves atomically only after the selected database user and exact grant-plan digest have been verified. A rollback may switch back one version only after the previous user, target, and exact grants are independently verified. The previous version remains on disk and remains discoverable as a secret reference; this implementation does not revoke its database account or delete its credential record. Account removal and secret retirement require a separate reviewed lifecycle operation.

## Source-bound migration privilege plan

The plan binds the current 201-entry manifest, expected terminal migration `0200_services_provider_credentials.sql`, canonical-model digest, every migration checksum, the migration runner source digest, the account-plan and credential-store source digests, and the existing B08/CI/0197/Place/legal/0200 grant-plan source digests. A changed grant source changes the plan evidence and complete digest; an unsupported migration statement, manifest, or model shape causes plan generation to refuse.

Analysis of the pinned lineage covers 1,215 SQL statements: 250 `CREATE TABLE`, 493 `ALTER TABLE`, 436 `CREATE INDEX`, 4 `CREATE UNIQUE INDEX`, 10 `UPDATE`, 4 `INSERT`, 2 `DELETE`, and 16 `DROP TABLE`. It records 16 data transformations and 41 destructive actions with statement digests: 23 `ALTER ... DROP`, 16 `DROP TABLE`, and 2 `DELETE` statements. The parser rejects SQL outside its reviewed grammar rather than guessing a privilege requirement.

| Target | Ownership key | Target hash | Plan evidence |
| --- | --- | --- | --- |
| Baseline `listify_wt_preview_main_baseline_20261129_f6562d638cd3` | `f6562d638cd3f2c1ba130b8a` | `c4cf35807b9cb608020e33ce9277e47097de4e258effefc50b72eb9623c4656e` | **Stale.** The prior grant and complete-plan digests predate the table-scoped migration grant redesign. |
| Commercial integration `listify_wt_preview_commercial_integration_5ec75efa97e0` | `5ec75efa97e0bb1d7611e365` | `65dd0823b34a012f79aac64344f09d7d982651560f875e75b96f29bd99c2edc3` | **Stale.** The prior grant and complete-plan digests predate the table-scoped migration grant redesign. |

Both plans were generated from the implementation worktree at base `46ea645c55f37472c2dda005bef8a229d285daf6`, using target identities derived from the registered preview paths observed at heads `a28e924d12bae9dd5903cbac8f79e2c35d9cb83d` and `473f934dc5c0b75115343903c8304981f736b4cf`. The plan digest binds ownership and target fingerprints, not branch HEADs or physical database state. These are proposed grant-plan digests, not evidence that either physical database has those grants or migration head.

The preview worktrees and their exact binding metadata are no longer available in the recovered checkout, so their target-bound digests cannot be safely regenerated here. Regenerate each plan from its restored, registered preview worktree before any account or grant operation. The prior digest values are retained in earlier handoff evidence and must not be used to provision privileges.

After the grant-scope review, the source-only plan was regenerated for this registered implementation worktree: migration grant digest `9fd80443ad424e4c791ac044cbc5c876f2b686ec72f48c3f0b4391c879c20072`, complete plan digest `980ba3b6d3aa3c8770d756d4c598e274cca5fac165ef15182a8f65737b78ab62`, 252 table grants, and zero database-level DDL grants. This is evidence for the implementation worktree target only; its database remains unreachable and no physical grant or migration state was observed.

The runtime plan contains 227 table-scoped grants: `SELECT` on 227 tables, `INSERT` on 217, `UPDATE` on 213, and `DELETE` on 202. These are applied only after migration to `0200_services_provider_credentials.sql`, when those tables exist. This follows the repository's existing CI/B08 table-scoped baseline plus reviewed table-specific 0197, Place, legal, and 0200 exceptions. The grants stay inside the target schema, but DML coverage remains broad across the application schema and must be reviewed with the runtime call-site inventory before provisioning.

The plan binds these additional source digests:

| Source | SHA-256 |
| --- | --- |
| `server/migrations/runSqlMigrations.ts` | `d29c64926012277205a5898fe4e1ba2a5884338f0e672fc5df2c6064266277bf` |
| `server/_core/databaseAuthority/isolatedCiCredentials.ts` | `d3aaa9cbc682929edfaca2f04637e6f5ee03e719f9ab64cd35c092fa30c9333a` |
| `server/_core/databaseAuthority/runtimeGrant0197Plan.ts` | `4ba3b5e251218dfe24185258a1bd38a036eb8a58a5f8a9c852dac3a41ab36fe4` |
| `server/_core/databaseAuthority/runtimeGrant0200Plan.ts` | `f6738ba470578b69c006bcc27c27de85ff1f09c2e3cce0da3f252ecf61a2e62c` |
| `server/_core/databaseAuthority/canonicalPlaceRuntimeGrants.ts` | `0508a17d302507c007646a08c14ec96256b12ff2f46cd68ff95110dba76d7ecd` |
| `server/_core/databaseAuthority/legalRuntimeGrantPlan.ts` | `2629197d6003ae0b9f96db5d27674a629f4dd482ff6a62da8167e74781b5a571` |
| `server/_core/databaseAuthority/legalRuntimeGrants.ts` | `4f0bea20d5429a238c6ee1484fb87051efce54080275463449cf614fcba76594` |
| `server/_core/databaseAuthority/localWorktreeAccountPlan.ts` | `d8c2ffbfe06ece087e3c17463301f57fbdc1f7907933dfb828d26a165e583da3` |
| `server/_core/databaseAuthority/localWorktreeCredentialStore.ts` | `6d5898ce7ec654a9a51e9a38ec383650cb8bb984e6502384b3e6c4fcfc112ba9` |

The revised migration plan emits 252 table-level grants and zero database-level DDL grants. Each statement is bound to one table in the exact target schema. Table-level `CREATE` is included where needed so MySQL can prepare grants before the migrations create those tables; it does not allow creating other table names. The plan's union of privilege names remains `ALTER`, `CREATE`, `DELETE`, `DROP`, `INDEX`, `INSERT`, `REFERENCES`, `SELECT`, and `UPDATE`, but each privilege is limited to tables whose statements require it. This narrows the earlier schema-wide `ALTER`, `DROP`, `INDEX`, `INSERT`, `REFERENCES`, and `SELECT` exposure. `ALTER TABLE` requires `ALTER`, `CREATE`, and `INSERT`; renaming requires the documented old and new table privileges. Foreign-key creation requires `REFERENCES` on the referenced table. No plan uses `ALL PRIVILEGES`.

The implementation also generated a fresh role plan for the permanent primary checkout after verifying its registered identity at `23485e2cfd8fd15d578e10f708f635360b61e6b7`: ownership key `a13744db62fb6b43ef95624a`, target `listify_wt_real_estate_portal_a13744db62fb`, and target fingerprint hash `7266f7014ff69d47d8f4ed8beef3cd801f169fb67144499a1dd1d6931441b280`. Its complete plan digest is `9fcc92943dca96a7381bb53478455fa871656801ddbbf66d38ca6fca4053957e`; the migration, runtime, and read-only grant digests are respectively `cdef2182ed17e7f48543b0e6f05c4e2e81847918a8782a073a502dde419a7701`, `c6857aec7244539951aa8f9311778e1f20a68f7e60f3783ee4ed31807b410866`, and `4b82939dbe9d84b1c4dac7c465dc95844185800099c30e0097513c91776c5412`. It contains 252 table-scoped migration grants, 227 runtime table grants, and one schema-scoped read-only `SELECT` grant; no schema-wide DDL privileges. This is source and identity evidence only: the service remains unreachable, so the database's physical migration state, accounts, and grants are unknown and no database operation has been performed.

The plan includes an explicit sequence: create the three target-bound accounts; apply the migration and read-only grants; generate the read-only migration plan; apply migrations to the expected head; then apply runtime table grants. The read-only role receives one `SELECT ON <target-schema>.*` grant because the initial migration plan runs before application tables or control ledgers exist. It remains unable to write and cannot access another schema. Runtime table grants are marked for the post-migration stage. Schema-level GRANT statements escape every underscore so MySQL cannot interpret the target database name as a wildcard pattern; table-level grants use the exact database qualifier supported by MySQL's table-grant rules.

`SESSION_VARIABLES_ADMIN` is excluded from runtime and migration plans. The runner reads `@@session.sql_generate_invisible_primary_key` and issues `SET SESSION ... = OFF` only when it observes `ON`. The MySQL 8.0 variable entry does not mark `sql_generate_invisible_primary_key` as restricted; MySQL states that a variable requiring a special privilege identifies that restriction in its entry. That documentation supports excluding `SESSION_VARIABLES_ADMIN` for this setting, but this remains a documentation-based conclusion rather than an experimentally verified grant test. The Authority server currently reports `OFF`, so the runner skips the SET branch here. No live least-privilege SET test was run. If the managed server rejects the session assignment, migration must stop before DDL and that failure must be reviewed separately. [MySQL system-variable privilege rules](https://dev.mysql.com/doc/refman/8.0/en/system-variable-privileges.html), [MySQL `sql_generate_invisible_primary_key` entry](https://dev.mysql.com/doc/refman/8.0/en/server-system-variables.html), [privileges required by DDL](https://dev.mysql.com/doc/refman/8.0/en/privileges-provided.html).

## Inventory, provisioning plans, and disposal plans

The read-only inventory checks the ownership profile and schema; enumerates `mysql.user`; compares `SHOW GRANTS` for all accounts; scans MySQL's database, table, column, routine, dynamic, and proxy grant tables for orphan rows; checks role and default-role relationships; counts live process-list connections by account; and validates private credential references. Escaped and wildcard database grants are matched against the exact target. Unexpected wildcard/global grants, unaccounted live target consumers, proxy identity relationships, and other uncertain account relationships block disposal. The root-socket connection used for this inventory admits only the fixed `SELECT` statements in the inventory and a validated `SHOW GRANTS`; it does not issue a session-setting statement. A failed or incomplete read marks the inventory uncertain.

`identity:plan` emits target-specific generated-account templates and all three exact grant plans. `identity:inventory` reads account, grant, role, process, and secret-reference state. `identity:disposal-plan` emits revoke/drop statements only as inert report text and only when every ownership, account, grant, consumer, and secret-reference check is complete. It has no disposal execution authority. An orphan grant row, shared `listify_app` grant, unexpected account, role edge, live connection, cross-owner secret reference, or incomplete query blocks the disposal plan. `identity:provision` is the separately gated provision path described above; there is still no account-removal or shared-grant revocation path.

## Compatibility boundary and follow-up

- Existing worktree profiles are preserved. An existing registered worktree without matching target-specific role credentials now refuses new local Authority connections rather than using shared `listify_app`.
- Current `advertising-self-serve` and `local-mirror` processes were not restarted, signaled, or reconfigured. Their already-running processes are not changed by this branch.
- CI role URLs and B08 protected identities keep their current resolution paths.
- The existing isolated-CI and B08 migration grant definitions still include `SESSION_VARIABLES_ADMIN`; this task does not alter those existing identity paths. The new local-worktree migration plan omits it based on the MySQL 8.0 variable documentation. Retiring the existing CI/B08 grants requires a separate reviewed change and, for B08, separate protected approval.
- The two preview database accounts have not been provisioned. Their physical migration heads, grants, and data readiness remain unknown.
- Before a preview can start, a separately approved lifecycle must generate the MySQL passwords, create the three exact identities, apply the matching grant digests, verify `CURRENT_USER()`, selected database, and observed grants, and store/activate the server-returned passwords. This implementation does not perform those operations.
- Shared `listify_app` grants are inventoried but not revoked. Existing legacy consumers must first be mapped and migrated to target-specific role records. Account retirement requires a later consumer-by-consumer plan and separate approval.

## Database safeguards and sources

The lifecycle create path creates only the database and ownership profile; it no longer grants privileges to `listify_app` or gives that account `SESSION_VARIABLES_ADMIN`. The lifecycle dispose path stops before dropping a database until the new complete identity inventory and disposal review are implemented and separately authorized.

MySQL's `SHOW GRANTS` reports account privilege and role assignments ([MySQL `SHOW GRANTS`](https://dev.mysql.com/doc/refman/8.0/en/show-grants.html)). MySQL stores database/table privilege rows and role relationships in distinct grant tables ([MySQL grant tables](https://dev.mysql.com/doc/refman/8.0/en/grant-tables.html)). MySQL permits grants on not-yet-existing tables only when the table-level grant includes `CREATE` ([MySQL `GRANT`](https://dev.mysql.com/doc/refman/8.0/en/grant.html)); database-level grant names also require escaping `_` and `%` to prevent wildcard access ([MySQL access-control matching](https://dev.mysql.com/doc/refman/8.0/en/request-access.html)). MySQL can return a generated cleartext password from `CREATE USER ... IDENTIFIED BY RANDOM PASSWORD`; any future executor must store that returned value immediately in the private store and must never log it ([MySQL `CREATE USER`](https://dev.mysql.com/doc/refman/8.0/en/create-user.html)).

Read-only commands added:

```sh
pnpm db:authority:identity:plan
pnpm db:authority:identity:inventory
pnpm db:authority:identity:preflight --database=<target> --ownership-key=<owner> --target-fingerprint=<mysql-target> --target-fingerprint-hash=<sha256>
pnpm db:authority:identity:disposal-plan
# Provision only after separate approval for the exact target, phase, and digest:
pnpm db:authority:identity:provision --phase=pre-migration --plan-digest=<reviewed-digest> --credential=lifecycle-admin --ack=<exact-target-ack>
pnpm db:authority:identity:provision --phase=post-migration --plan-digest=<reviewed-digest> --credential=lifecycle-admin --ack=<exact-target-ack>
```

`identity:plan` performs source analysis without connecting. The inventory commands connect to the Authority-owned local server using the lifecycle administrator and issue reads only. No migration, database data write, account, grant, credential, production, or application operation is authorized by these commands or by this plan.
