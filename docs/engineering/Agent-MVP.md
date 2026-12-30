# Agent Operating Engine — MVP Journey (living report)

## 30 December 2026 · Agent landing page technical acceptance

The founder accepted the Agent landing page MVP candidate on `feat/agent-client-acquisition-20261230`, based on `442bfd7c` and current with `origin/main`. The work includes the accepted Agent sections and supplied acquisition/profile artwork, governed commercial presentation, 15-question FAQ, customer-support links, public route prerender and sitemap entry. Final acceptance corrected hydrated route metadata to use shared `MetaControl` and aligned the deep-link anchors beneath sticky navigation. The page remains indexable while paid acquisition remains independently paused. This candidate is unmerged and not deployed.

Final local checks: 76 focused tests passed across seven files; `lint:tsnocheck-baseline` and `type-check` passed; `lint:check` passed with 0 errors and 19,523 repository-wide warnings; production build passed. Generated HTML and hydrated browser metadata each have one approved title, description, canonical and matching social tags; `og-image.png` is 1200×630. Static and hydrated route checks passed. Chromium verified the page and anchors at 390, 768, 1440, 1920 and 3440px with no horizontal overflow, seven visible images loaded, and all 15 FAQ items present. Lighthouse snapshot: SEO 100, best practices 100, accessibility 96; remaining contrast findings are in the shared footer attribution. The vendor bundle is 1,915.6 kB (510.37 kB gzip), an existing repository-level build warning. The local preview at http://127.0.0.1:3000/advertise/sell/agents uses a read-only sample catalogue. Port 5177 and production infrastructure remain untouched. PR integration is pending.

## 30 December 2026 · Agent Hero V3 founder preview

Branch `feat/agent-hero-v3-20261230` is unmerged, based on `47f254de`. The founder approved the centred reference for implementation. The Agent hero is capped at 1600px, with a 1408px maximum content rail shared by the desktop navigation. At 3440px the white margins measure 920px each. The photo keeps the same crop at 1600, 1920, 2560 and 3440px. Visual comparison and browser checks covered 390, 768, 1280, 1440, 1600, 1920, 2560 and 3440px. All four offer icons were visible with no horizontal overflow. The mobile offer follows the photo and the menu navigates to the workspace. The focused commercial truth suite passed 8/8. The local preview at http://127.0.0.1:5070/advertise/sell/agents uses a labelled, read-only sample catalogue. The acceptance environment on port 5177 and the production release are unchanged. Edward accepted the centred hero in the local preview on 30 December 2026. Integration and deployment are pending.

_Last updated 2026-12-29 22:25 SAST · private VM3 API and homepage preview passed · commercial HOLD_

## 29 December 2026 · Private VM3 homepage preview passed

**Availability reconciliation.** The generated company context's blanket
`Production — NOT AVAILABLE` status came from the retired Azure checks and the
public API hostname's no-response state. It is stale for private VM3
availability. VM3 is the production target, and the pinned paired image for
`f4f6af0100fb80297c7eb47cfe790702a1b22391` is running privately. The startup
receipt reported `DB_OK`, `REDIS_OK`, `WORKERS_OFF` and `SALES_PAUSED`; the
private TLS preview returned the matching production version and API readiness.
Edward confirmed that the homepage displayed in the dedicated Chrome preview.
The private start is recorded under APP-028 with plan `660b5a1cba6a14512aeaa6f37e1bd023b548d1adf952500e0ac80239dfe57974`, receipt `4fef4b95aa44a557d9363f089df9c5dee8b1b356d5a27aaf8ce79273f4828f5b` and VM3 binding `8c5c9c40f26913550d74038adc667ca949cfac575e79c87617f32fb9cd1f88d9`.

This is not public availability. The public API still has no public route;
Caddy/public ingress, DNS and public certificate work remain held. The Azure
subscription and billing state does not describe the VM3 deployment. Workers,
dispatch and paid intake remain off. The preview used local hostname routing
and a temporary, profile-scoped certificate pin; it changed no public DNS,
system trust or VM3 configuration.

**Bounded hosted Agent acceptance procedure.** Begin each attended session by
checking the target binding, image digest and `version.json` revision; require
API readiness with database and Redis healthy, workers off, and paid sales
paused. Use the private preview only. Review the homepage, Agent entry and
paused commercial routes without submitting customer or payment data. Record
the build, UTC time, redacted evidence and any defect.

Do not write acceptance records to VM3 production. The complete Agent product
journey can be checked without production writes by the existing B04 browser
test in a job-scoped GitHub Actions MySQL 8.4.13.1 service with ephemeral
Redis. Its exact command is the CI step in `.github/workflows/ci.yml`:
`pnpm test:browser:authority -- --config playwright.b04-independent-agent.config.ts --reporter=line`.
The test generates a `B04 Independent Agent <run-id>` subject,
`b04-agent-<uuid>@invalid.example` identity, a synthetic reviewer, and
`b04-prospect-<uuid>@example.test` and `b04-tenant-<uuid>@example.test`
enquiries. Verification links are captured in the runner's mode-0600
`/tmp/property-listify-b04-<workspace-hash>-email-capture.jsonl` file. The
fixture has no real mailbox, Resend send or bank transaction.

Within that disposable database only, B04 writes registration and profile
records, an invoice and payment notice, synthetic finance approval and
90-day Agent entitlement, sale and rental listings, public projections,
enquiries and CRM follow-up/showing records. It archives its listings and
removes its synthetic legal fixture; the remaining test records stay confined
to the job's disposable database, which is destroyed with the runner. The
verification capture and Playwright output must not be uploaded as artifacts.
This proves the product state transitions and CRM journey, not real EFT
settlement, Resend delivery or worker dispatch. Those external effects need
separate controlled verification.

The successful run for the current paired image source `f4f6af0100fb80297c7eb47cfe790702a1b22391`
did not execute B04: the CI job is currently restricted to the historical
`infra/vm3-prepurchase-20261226` branch. Run the existing B04 test once against
the exact current application source on an isolated hosted runner before
claiming full paid-Agent journey acceptance. Keep production acceptance
read-only until Edward approves a real test subject, mailbox, permitted writes,
and any outbound worker delivery. Stop on an unexpected production target,
entitlement, external recipient, public exposure or worker dispatch.

The separate production pass remains read-only: registration/package route
inspection, profile and discovery surfaces, and readiness checks only. It
cannot claim invoice/EFT/entitlement acceptance. Production workers and
dispatch stay off unless their exact admission and delivery scope is separately
approved. No renewal, Agency/Developer intake or commercial activation is part
of this pass while the commercial hold remains active. A paid customer journey
and public discovery still require the separate commercial and public-release
decisions in the launch register.

**Status.** Homepage and read-only readiness preview passed. Stateful Agent
acceptance has not run. No production database writes, customer messages,
worker activity, public ingress, DNS changes or commercial activation occurred
as part of the preview.

## 29 December 2026 · VM3 backup closure and paired Agent MVP image

**Database and recovery baseline.** The target-bound VM3 serving grants, National Places and commercial foundation releases were applied through Database Authority and verified. The approved legal bundle remains installed. Sales are paused. The encrypted Restic repository passed remote integrity and isolated restoration checks. The ten-minute timer passed at 11:50 SAST (`VM3_TIMER PASS`); later scheduled snapshots completed after the supervised lock/cache correction. The production database and existing snapshots were preserved.

**Release artifact built and published.** App source `f4f6af0100fb80297c7eb47cfe790702a1b22391` was built on GitHub Actions as one `linux/amd64` frontend/API/worker image. The embedded shopfront probe passed origin separation, admission, redirects, maintenance and the Agent entry check. PR #851 fixed the publication tag, passed all required CI checks and merged as `01fa0244a4949222fc7aa549cdd3e97515bba7f8`. The immutable image is `ghcr.io/doscoding187/property-listify-vm3@sha256:7f66085f87e8b4d76fb96a63813b4edb0ea4adca9ddc6216a9530049ccf0de69`. Its GHCR package is private. No image was pulled to VM3 and no application container was started.

**Deployment remains gated.** A sanitized root-only inventory of `/etc/listify/private`, worker configuration and GHCR pull authentication is pending. The release packet contains example templates, not actual runtime credentials. The rotated SSH key was reverified. The current generated company context still marks production unavailable and prohibits deployment, so API, workers, Caddy, public ingress, DNS and commercial activation remain off. No credentials or production configuration were changed during this release preparation.

**Next objective.** Complete the one-time sanitized VM3 inventory, resolve only confirmed missing runtime inputs and private GHCR pull access through their applicable approvals, and wait for the production-availability gate to clear. Then obtain a separate exact-image, exact-target approval before staging or starting the API on loopback. Worker admission/dispatch, public ingress/DNS and commercial opening remain separately governed.

## 28 December 2026 · VM3 legal release and reference-grant correction

**Production legal release verified.** Under the separately approved, target-bound legal release plan, Database Authority installed and verified `property-listify-legal-2026-11-07.1` against the VM3 target. The legal active pointer changed; the operation did not alter migrations, acceptance records, schema or serving grants.

**Reference data remains held.** Branch `infra/vm3-reference-grants-20261228` from `72ed0e6b` (#847) is under review. The commercial release was denied INSERT on `plans` before installation. The only grant proposed is that missing INSERT for the migration identity. The existing baseline supplies SELECT on `plans` and SELECT and INSERT on `plan_entitlements`. The socket operation checks the full baseline and resulting inventory. It requires separate approval.

**Places preflight reproduced locally.** All 266 table privilege sets matched the retained VM3 bootstrap plan. On the owned MySQL 8.0.46 schema at 0223 the verified inspector saw zero differences and 47 enforced checks. The same schema comparison under the migration role after the accepted ledger check returned 698 differences, sufficient to refuse before a transaction. The historical VM3 error was sanitized, so the original cause remains unconfirmed. The candidate checks schema through the same VM3 inspector before taking the migrator lock. A mocked test refused the wrong account and physical drift before writes, then completed with a verified inspector. The earlier 923-test result predates this change.

**VM3 service inspection.** Edward authorized read-only checks and post-merge planning only. The pinned MySQL and Redis containers were healthy with no published ports on the internal bridge. Host key, persisted UUID and verified CA reproduced the approved environment binding. The disposable service stopped cleanly. No production grants or reference writes occurred. Next, complete CI, merge, then generate fresh grant and reference plans from the exact merged revision for independent approval.

**Backup readiness remains open.** Restic is present on VM3, but an S3 repository, dedicated scoped credentials, recovery-key custody and the automated backup timer have not been configured or verified. No public application deployment, DNS cutover or commercial activation has occurred.

This file is the authoritative engineering record for the Agent MVP
workstream. It is synchronized to the founder's Obsidian vault
(`03 - Build and Technical/Engineering Reports/Agent-MVP.md`) by
`scripts/sync-engineering-report.sh`. Update this file at material
milestones; never edit the vault copy independently.

## 27 December 2026 · Protected VM3 establishment candidate

**Merged.** PR #846 merged at `b407b92b`. The protected VM3 implementation establishes a fresh native MySQL target through Database Authority, with pinned host, CA and server UUID binding, socket-only administration, protected bootstrap and serving plans, and the existing release runner for the immutable 224-file manifest through `0223_agent_profile_submission.sql`. Azure provisioning remains tied to its registered target. All 12 CI checks passed at tested head `15e58924`. No production service or database operation has been performed.

**Local and hosted evidence.** The frozen install confirmed canonical manifest `e4d9bc9db3852b7fd2532b7a5d5f8e11f975dba456529f3db830cf18f3754a1d`. All 922 static authority checks, repository lint and type checks passed locally. Isolated driver simulation covered bootstrap refusals and secret redaction. Offline Compose staging rejected a wrong worker binding. The encrypted 16 MiB Restic round trip and failure/overwrite checks passed. GitHub ran all 12 checks on the exact PR head, including disposable VM3 migration, worker concurrency, snapshot recovery and image rollback. Actual provider identity, TLS, grants and recovery remain to be verified on VM3 after direct founder authorization.

**Approval path.** Direct explicit founder approval from Edward is valid. Chief of Staff coordination is optional and is not an authorization prerequisite. Approval remains separate for service startup and read-only target identity inspection, bootstrap, migration application, serving grants, and any later deployment or commercial operation. Follow `ops/vps/README.md`. No production access, credential creation, migration, application rollout, DNS or commercial change occurred as part of this governance update.

## 27 December 2026 · Initial VM3 provisioning complete

**Host only.** This supersedes the initial SSH and reboot items below. Verified the Ed25519 host identity through the provider console. The dedicated operator public key matched the local agent, the supplied randomart and the installed key. An independent named SSH session proved password-protected sudo before any restriction. The initial timer failed safely because the runtime filesystem disallows program execution. Restored the original policy, staged the recovery script in a root-only location, validated sshd and repeated with a working six-minute rollback timer. Verified a fresh login after the reload and again after limiting port 22 to the current administration IPv4. Cancelled the timer. Direct root, password and keyboard-interactive SSH are disabled. The named operator has no direct Docker socket access.

**Reboot verified.** Ubuntu 24.04.5 LTS booted kernel 6.8.0-163-generic. The original privileged session ended. The pinned client profile reconnected with public-key authentication only. The Xterm.js recovery login prompt returned and both console getty services are active. NTP synchronized, system state running, zero failed units, no pending reboot, approximately 5.3 GiB available and 94 GiB free on the root filesystem at idle. UFW, Docker, containerd, AppArmor and automatic security updates are active. The Docker forwarding guard ran successfully at boot. Both expected bridge interfaces returned. Caddy and caddy-api remain masked pending approved proxy configuration and certificate readiness. SSH was the only external listener. Connections to TCP 80, 443, 5000, 3306, 6379, 2019, 2375 and 2376 timed out from the administration network. No second external source was tested.

**Recovery and next decision.** If the administrator public IP changes, use Elitehost Access → Xterm.js to authorize only the new confirmed source address, verify a new key login, then retire the previous address. Preserve console access. Keep Caddy masked until separately authorized, then review the configuration before unmasking only the intended service. No application or data-plane workloads were launched. Hosted load, backup recovery, provider delivery and release acceptance remain untested. Draft #846 on `infra/vm3-prepurchase-20261226` remains unmerged with build evidence on `0e59e6e6`. Next gate is review and explicit approval of the native database installation and grants. No database, application release, DNS, certificates, billing or commercial action.

## 27 December 2026 · VM3 initial host preparation

Edward signed into the recovery console. The provider view, console and private SSH connection agreed on the server identity, including the Ed25519 host fingerprint. The Ubuntu 24.04.5 LTS amd64 KVM guest has two EPYC 7443 vCPUs, 5,925 MiB usable RAM, no swap and a 100 GiB virtual disk with 94 GiB free. The 4,908 MiB combined application ceilings leave 1,017 MiB for the OS and other processes at peak. Hosted workload acceptance remains outstanding.

**Host changes only.** Signed Ubuntu package indexes refreshed with zero pending upgrades. Docker 29.1.3, Compose 2.40.3, Restic 0.16.4 and Caddy 2.6.2 installed. Both Caddy units are masked until authorized proxy setup. Journal and container logs bounded, automatic updates and time sync enabled. UFW defaults deny ingress and routing on both IP families. Docker has public uplink forwarding guards and loopback binding defaults. The internal data and outbound networks have zero endpoints. Verified no images, volumes or containers, no failed units and only SSH listening externally.

**Incomplete security work.** The initial SSH rule still allows port 22 from any source and the initial root and password authentication settings remain in place. Finish the operator-owned encrypted SSH key and validate an independent named sudo login before restricting access. Verify recovery, restrict SSH to the approved administration source and confirm a new login before rebooting into the installed 6.8.0-163 kernel. Recheck access, forwarding, time, resources and service health after boot. Never record credentials in this report.

Only host preparation was authorized. The application remains unavailable. No database, application deployment, DNS, certificate or commercial action. No changes to the unmerged implementation on draft #846, branch `infra/vm3-prepurchase-20261226` with CI at `0e59e6e6`.

## 27 December 2026 · VM3 activation verified

Edward authorized initial host provisioning only. The authenticated Elitehost management view shows the expected VM3 running with 2 CPU cores, 6 GB memory, 100 GB storage and Ubuntu 24.04 LTS. The recovery console reached the Ubuntu 24.04.5 LTS login screen. This supersedes the earlier activation uncertainty. The historical account balance is outside this workstream.

**Next objective.** Verify the SSH host identity through the console and establish private operator authentication. Test an independent administrator session and recovery access before tightening SSH. Guest capacity, hardening, firewall and container engine validation remain pending. No live changes at this checkpoint. Infrastructure branch `infra/vm3-prepurchase-20261226` remains unmerged on draft #846 with CI evidence on `0e59e6e6`. Protected data operations, application deployment, DNS, certificates and commercial opening remain outside the authorization.

## 27 December 2026 · VM3 payment confirmed

Edward purchased one Elitehost VM3 (2c6g100) with Ubuntu 24.04 LTS. The order confirms R359 monthly. The receipt confirms R312.17 plus R46.83 VAT, paid in full for 27 December 2026 through 26 January 2027. No VM3 balance remains. This supersedes the purchase gate, VAT contingency and first-of-month assumption below. The steady infrastructure estimate is R425.77/month including the existing domain reserve and projected S3 usage. Separate account balances and transition costs require reconciliation.

**Historical note.** This earlier purchase-stage status predates host activation and PR #846 merge. Its former Chief of Staff prerequisite is superseded by the direct founder authorization rule recorded above.

## 26 December 2026 · VM3 order and production preparation

**Current decision.** Edward approved one Elitehost VM3 for the website, API, native MySQL, Redis, Caddy and workers. Retain external S3 storage and encrypted off-host backups. The target budget excludes recurring Vercel. Preserve the accepted Agent Engine. This supersedes earlier provider and runner holds. No order, merge, deployment, credentials, shared database, certificate, billing, DNS or sales change.

- **Hosted verification complete.** [All ten checks](https://github.com/Doscoding187/real_estate_portal/actions/runs/51951360212) succeeded on [draft #846](https://github.com/Doscoding187/real_estate_portal/pull/846), branch `infra/vm3-prepurchase-20261226` at `0e59e6e6` on merged `c9435dcd` (synthetic merge `0350ba79`). The [last job](https://github.com/Doscoding187/real_estate_portal/actions/runs/51951360212/job/160625543274) passed, with 4,582 passes and 87 skips in its final Vitest batch. No CI job was skipped. No product changes. The qualification below remains synthetic. Local evidence updates from `183ac17c` onward are outside the tested PR.
- **Local handover.** Supplied the one-page order sheet, provisioning instructions and a proposed runtime and worker grant review for all 243 tables. Checked 13 shell blocks, 19 package commands, digest pins and the example inputs with Compose 2.40.3, `ops/vps/stage` and `check-stack` offline. No service start. The approved architecture still needs a reviewed native installation procedure bound to the new target. Azure and CI bootstraps are ineligible.
- **Before ordering.** Verify the itemised VM3 monthly quote, VAT, immediate charge, recovery access and cancellation. Expected R425.77/month, R479.62 with additional VM VAT, subject to S3, FX and existing free allowances. Confirm separate handling of the failed Vercel renewal and any overlap. Get Edward’s written approval for the actual order and any automatic provisioning.
- **Before opening.** Separately control Vercel main deployment before merge, qualify the approved merged SHA, publish a paired immutable release privately and verify physical host, TLS, identities and protected fresh release. Require hosted capacity, controlled delivery, off-host restore, rollback, approved web cutover and staffed Agent acceptance. Preserve mail, DNS and team dependencies during Vercel exit. Production remains unavailable and paid intake stays closed.

## 26 December 2026 · Final bounded pre-purchase result

[Draft PR #846](https://github.com/Doscoding187/real_estate_portal/pull/846) remains unmerged on `infra/vm3-prepurchase-20261226`. The following evidence supersedes the interim run notes below. Keep purchase and sales paused until the all-in cost and exit from overlapping hosting are resolved. No provider or production changes were made.

**Technical rehearsal passed on `0e59e6e6`.** GitHub tested merge revision `0350ba79` in [run 51951360212](https://github.com/Doscoding187/real_estate_portal/actions/runs/51951360212). Dedicated infrastructure branch with commits `658f7b27`, `a36f21c6`, `125f275e` and `0e59e6e6` on `c9435dcd`. No change to Agent features or the migration baseline.

- [Database](https://github.com/Doscoding187/real_estate_portal/actions/runs/51951360212/job/160623862188) passed all 224 migrations through 0223 on MySQL 8.4.13.1 (server 8.4.13), 241 application tables, all 47 enforced CHECKs, credential grants, FK and lifecycle checks. Local and hosted `pnpm db:authority:check` passed 918 tests.
- [Constrained verification](https://github.com/Doscoding187/real_estate_portal/actions/runs/51951360212/job/160623862220) passed both B04 browser cases, 26 Agent and renewal integrations, 10 lead and 15 transactional email tests. Both worker test processes overlapped all 4.518 s of the encrypted backup. A separate blank MySQL instance matched all 162,366 rows, 243 tables including ledgers, 3,393 physical columns, DDL and next-ID checks in 25 s from extraction. The earlier discrepancy was redundant charset spelling. Physical column metadata is checked independently.
- Shared two-CPU quota, affinity and 6 GiB memory limit with swap off for MySQL, Redis and the active test steps. Peak 3.55 GiB, zero OOM kills. The test runtime and browser ran inside this limit. The build, separate restore instance and isolated paired image checks ran outside it. Worker provider transports were simulated.
- [Paired image](https://github.com/Doscoding187/real_estate_portal/actions/runs/51951360212/job/160623862335) built and passed Caddy routes, maintenance and admission checks. Recreated the healthy web container after rejecting an invalid revision in 1 s. The rollout script used simulated readiness and Docker responses. No image was published.
- [Repository checks](https://github.com/Doscoding187/real_estate_portal/actions/runs/51951360212/job/160625543279) passed `pnpm run lint:tsnocheck-baseline`, `pnpm run lint:check` and `pnpm run type-check`. Local ESLint had 0 errors. Local TypeScript exhausted the limited heap. Hosted TypeScript passed. `git diff --check`, the application build and the separate geography browser job passed. See the live checks for the broader repository suite.

Keep commercial and hosting decisions separate. The runner cannot establish actual disk and network behavior, production credentials, provider delivery, off-host restore times or a full live service rollback. Require separate approval before purchase, protected provisioning, deployment, DNS, billing or paid intake.

## 26 December 2026 · Interim runner qualification

**Draft only.** [PR #846](https://github.com/Doscoding187/real_estate_portal/pull/846), branch `infra/vm3-prepurchase-20261226`, commits `658f7b27` and `a36f21c6` on merged `c9435dcd`. No production, customer, sales or provider action. No product changes.

- The [pinned DB job](https://github.com/Doscoding187/real_estate_portal/actions/runs/51949782201/job/160618877516) passed on MySQL Community 8.4.13 from image 8.4.13.1. Fresh chain through 0223, schema congruency, consumer readiness, 47 enforced CHECKs, FK and lifecycle verification and actual grants matching the isolated CI plan. Native production bootstrap remains a separate authority decision.
- The [paired image job](https://github.com/Doscoding187/real_estate_portal/actions/runs/51949782201/job/160618877738) passed the clean build, non-root artifact guard, network-isolated web container recreation after a rejected revision, routing and simulated rollback. No registry publication or full database-backed production rollback.
- [Restricted runner](https://github.com/Doscoding187/real_estate_portal/actions/runs/51949782201/job/160618877305) passed both Agent browser cases with governed synthetic legal content and a fresh synthetic reviewer, plus 26 Agent and renewal integrations. Aggregate 2 CPU quota and 6 GiB cap included the database, Redis, test runtime, browser and Vite. Peak 4,034,609,152 bytes and zero OOM kills. Provider I/O, persistent delivery and simultaneous production traffic remain unproven.
- The first recovery run flagged a schema difference. The second stopped at a worker timing assumption before a new snapshot. Require measured overlap, successful tests, full restored row and DDL comparison, and a separate operational review before ordering. Keep spend and commercial acceptance on hold pending the outcome.

## 26 December 2026 · VM3 paired release rehearsal

**HOLD purchase and paid intake.** Keep Elitehost VM3 as the candidate. The remaining technical purchase tests can run on a separate disposable Linux amd64 runner. They do not require renting a server. No live probes, purchases, account, DNS, certificate, shared database or production changes were made.

**Unmerged work.** Branch `infra/vm3-prepurchase-20261226` on merged `c9435dcdf3d073c65ad9caf07c1cdefc3787a65d` (#844). Local changes only, no PR, image publication or deployment. The Agent product, migrations and commercial rules are unchanged. This milestone supersedes the earlier API-only routing and image selection findings below. See `ops/vps/README.md` for installation, gates, worker admission, backup and rollback.

- One application image pairs a production web build with the API by full Git revision. Caddy defaults to restricted direct clients, redirects the apex to HTTPS www with 307, pins the upstream Host, and handles robots and sitemap responses through the API. Only the loopback API port is published. CPU and memory contention and a shared failure domain are the trade-offs. Keep builds off the VM.
- The portable production handler checks the revision, prepared HTML and app shell. Existing maintenance and development redirect logic stays in use. Require the real approved build inputs and an end-to-end session test before switching. The existing Vercel integration still targets main. Coordinate triggers, DNS ownership, mail records and the rollback window before merging or retiring the old service.
- MySQL 8.4 no longer reports [default_authentication_plugin](https://dev.mysql.com/doc/refman/8.4/en/mysql-nutshell.html). The diagnostic now accounts for this on the 8.4 line. Authentication policy and proxy checks remain mandatory. No grant or authority relaxation. The local disposable-worktree target was classified and inspected only. No schema apply or account provisioning.
- Compose checks now reject unexpected data service images or commands, invalid Redis ACLs and an unpaired web role. Redis AOF replay previously lost rate-limit expiry under the restricted ACL. Adding PEXPIREAT preserved both the counter and expiry after restart. Backup runs are scheduled every ten minutes, with empty and failed streams excluded from successful recovery points. A timer alone cannot establish recovery objectives.

### Local evidence and limits

Verified official linux/amd64 manifest, image configuration and selected executable layer hashes. The following are qualification candidates. Full container startup and a published application digest remain open.

| Component | SHA-256 of platform manifest | Observed locally |
| --- | --- | --- |
| [MySQL 8.4.13.1](https://hub.docker.com/v2/repositories/library/mysql/tags/8.4.13.1) | `5f6879400661ce93f2d9080c9855cb8b3e2a65b1a509986abb21e78f44268b00` | Server and dump report 8.4.13. Compose flags passed mysqld --validate-config. Help confirmed secure transport, 1 GiB buffer pool, policy and three proxy flags, no mandatory or auto-generated PK. Dump options parsed. No engine initialization, TLS handshake or migration run. |
| [Redis 8.2.13](https://hub.docker.com/v2/repositories/library/redis/tags/8.2.13) | `a99021b1e36a5820dbd79c04eba297494feeb9e7840f340da0cbbcd0f245ba07` | Private socket only. Anonymous and CONFIG denial, authenticated cache, script, AOF and expiry across restart passed. |
| [Node 22.24.0 bookworm slim](https://hub.docker.com/v2/repositories/library/node/tags/22.24.0-bookworm-slim) | `3f85f6ebae3420802287ac84c5d8f12390b5b594d1348c23940151ea59a2e3e6` | v22.24.0 ran the web and staged environment checks. The paired container build remains pending. |

- Real Caddy 2.6.2 on loopback, Express and the existing production-mode web artifact at `3d5ce5ef`, with synthetic API, readiness and redirect responses. Passed allowed and denied clients including spoofed headers, apex path and query, host separation, metadata and security headers, national and Agent HTML, deep link, asset, SHA rejection, redirect safety, maintenance GET/HEAD and upstream loss. No customer traffic, ACME, live mail or database. The compared frontend inputs were unchanged through the integration base. This artifact is only a test fixture.
- Compose 2.40.3 rendered and validated synthetic staging inputs. Restic 0.16.4 completed a 16 MiB encrypted stream round trip, repository integrity and byte comparison. Partial, empty and overwrite cases failed safely. Simulated API and web revision mismatches returned to the old revision with intake paused. No running Docker engine was available. These checks do not establish independent database restore, transactional reconciliation or timed rollback.
- `pnpm db:authority:check` passed 918 tests in 81 files, 112 classified utilities, inventory of 241 tables and 224 migrations and lifecycle checks. The focused four-file run after pinning passed 37 tests with overlap. The [merged database job](https://github.com/Doscoding187/real_estate_portal/actions/runs/51610242419/job/159520427428) proved the fresh chain through 0223, 47 physical CHECKs and identities on **8.4.7**. The new CI configuration pins all three database services to the candidate. No run on that patch has been claimed.
- The guest launcher requires 7,168 MiB available including host reserve. One sample showed 2,378 MiB available and under 1 MiB swap free. No cache purges, swap changes, service stops or memory override. Use an existing clean runner with Docker and adequate headroom. A smaller guest cannot qualify VM3.

### Qualification boundary

The next gate is a private-data-free rehearsal on a standard hosted runner. Use the exact image pins, isolated test identities and synthetic transactions. Keep billing and account records outside the public repository. Prior approval, listing, EFT and CRM decisions stand. Require separate purchase, native bootstrap, hosted acceptance and Agent-only opening decisions. No production work is authorized.

## 24 December 2026 · Fresh disposable schema through 0223 verified locally

**Local evidence only. Paid opening NO-GO; production unavailable.** On merged baseline `0785aea8` (PR #843), clean task worktree `infra/d008-fresh-schema-20261224` exercised a fresh exact-worktree target `127.0.0.1:3307/listify_wt_d008_fresh_schema_20261224_dc967dcd3a93` without changing `/mnt/data/listify-portable` or existing databases. No hosting purchase, provider provisioning, DNS/TLS change, protected database operation, worker admission or deployment occurred.

- **Scoped isolation and approvals.** Created only the owned disposable-worktree database, then applied the manifest's 224 migrations through `0223_agent_profile_submission.sql` and verified all 241 application tables. Edward gave phase-scoped approval in conversation for pre-migration identity provisioning plus migration apply/verify, then separately for post-migration runtime provisioning. The identity plan version 1 digest `3241146e4f340ac1cb656052f9f9da93519af3ab1ba180888a31e88c994a753b` used target fingerprint `19b00b8912bbc3d79ec7865b7561222da7b3941ce16cb23a10f215645f866378`. Migration and read-only accounts were created first, then the runtime account after migration. Credentials remained private to the local Authority. No approval file was created.
- **Migration and schema proof.** Migration plan digest `ba805046ca5a8748c1ab108e4189f1d84e0c0678bf0cb67b1756976871fc46b5` had `acceptedOldHead: null`, expected `0223` and 224 pending migrations. One locked apply applied all 224, from `0000_canonical_launch_baseline.sql` through `0223_agent_profile_submission.sql`. Replanning with accepted old head `0223` returned zero pending. `db:schema:congruency` matched desired and actual digest `abb566374f93511408db67c1f203fc55a7b2d9601790aba67840b4f8361b7831` with no differences and all 47 constraints enforced. Status reported `manifest-head-ready`, `no-incomplete-attempts`, exact worktree ownership and `schema-congruent`.
- **Reference data and readiness.** Prepared and verified `canonical-places-national-v1` (9/9 provinces, 17,664 Places, 17,655 containment edges), `canonical-launch-foundation-v1` digest `aaac24d45d655d2702348aa948ff53742358d9c6af95f8dfcbf7da3ab758a780` (90-day `developer_launch_access`, `launchFeeMinor: 149900`, entitlement `unlimited_development_portfolio`), and `search-to-lead-v8` digest `41f6bf56cf902a7fe68855a8c515cb516a28e4f7cd6b14f24a5325e4e0fd18a8` (3 eligible properties and one development). `db:readiness --purpose=location-discovery` and `--purpose=search-to-lead` returned `applicationReady: true`; Authority status reported `Application Readiness: ready`. Standalone `db:scenario:verify` refused in development mode as documented; rerunning under `NODE_ENV=test APP_ENV=test` passed, including duplicate-replay handling, excluded-property refusals and role-scoped authorization checks.
- **Consumer coverage after migration.** Focused `pnpm test:authority` on `agentProfileReview.test.ts` and `integration.agent-profile-reconsideration.test.ts` passed 2 files / 19 tests against the exact disposable target. Coverage included explicit submission, queue and inbox admission, duplicate submission timestamp retention, edit resubmission, rejection/reconsideration, approval without paid entitlement and audit cleanup. Post-test status, Search-to-Lead readiness and the governed scenario verifier remained ready.
- **Remaining D-008 boundary.** This proves the fresh merged schema path, scoped local identities, reference data and governed consumer checks only. No reviewed MySQL 8.4/Redis image digest, application deployment, worker admission, restore under load, capacity/24-hour run or hosted acceptance exists. Latest host measurement had 2,942 MiB available against the 7,168-MiB full-guest gate; host `restic` remains absent and full `db:authority:check` remains unconfirmed. `ops/vps` and runtime images are unchanged.

## 23 December 2026 · D-008 local guest harness rehearsal (partial)

**Preparation evidence only. Paid opening NO-GO; production unavailable.** On merged baseline `f85d28a9` (PR #842), a disposable Ubuntu 24.04 amd64 QEMU/KVM guest (2 vCPU, 1792 MiB RAM, 100 GiB virtual disk, restricted user-mode network) exercised a synthetic D-008 harness. The relevant `ops/vps` files are byte-identical between preparation commit `51988080` and `f85d28a9`. No repository source or application image was changed for this rehearsal. The guest was cleanly powered off; its qcow2, console and logs remain on the local host under `/tmp/d008-rehearsal-20261223`; no secrets are recorded here.

- **Stack checks passed on synthetic runtime.** Guest images were `d008-local:synthetic` (MySQL `8.0.46`, Redis `7.0.15`, Node `v22.22.3`). The fixture database `listify_rehearsal` held only a two-row `rehearsal_probe` table and fixture-scoped accounts. MySQL `VERIFY_IDENTITY` TLS passed; plaintext TCP was rejected with `ERROR 3159 (HY000): Connections using insecure transport are prohibited while --require_secure_transport=ON.`; server reported `UTC` and `@@require_secure_transport=1`. Redis rejected unauthenticated access (`NOAUTH Authentication required.`), accepted authenticated operations, rewrote AOF and retained `rehearsal:persist` after container restart. These are unpinned synthetic versions, not the required native MySQL 8.4 images or the application schema.
- **Online backup and recovery harness passed.** An online writer took `listify_rehearsal.rehearsal_probe` from 77 rows before the dump to 202 immediately after it and 2,002 when the writer finished. `mysqldump --single-transaction` took 503 ms and emitted 152 consistent rows, SHA-256 `a51ff5d2f000c9689078547c9b4877816a594661870fad74ed54be0c3620a78b`. Restic backed up the dump in 592 ms (snapshot `65e6c873`, tag `listify-complete`); `restic check --read-data` passed and the restored dump had the identical hash and 152 rows. The primary was stopped and confirmed unreachable. A separate fresh MySQL data directory imported the dump, returned 152 rows, rejected plaintext and returned `CHECK TABLE ... OK`. This tiny fixture does not establish workload, retention or queue recovery on the pinned images.
- **Rollback harness passed with the actual `ops/vps/roll-api`.** The tested script SHA-256 is `206bb40293dc1e3932ec80f75034f8b15b646ccf2bc4807b6bef7d03af962d2f` on both `51988080` and `f85d28a9`. Three synthetic revision-labelled Node API images (old, stale, healthy) were pulled by immutable digest from a temporary TLS local registry. The old revision became ready. The stale candidate failed readiness verification with exit `1` and `Candidate failed. Restoring previous local image with intake paused.`; `.env` and the running old image remained unchanged. The healthy candidate became active with matching image, revision and `PAID_MVP_SALES_PAUSED=true`. `./ops/vps/test-roll` also passed on the merged source. This proves control-flow and file/compose handling only; no real application routes, workers, queue admission or provider delivery were tested.
- **Capacity was observed only at rest.** Guest recorded 1715 MiB total RAM, 1303 MiB available, zero swap, 93 GiB disk available, Docker/Caddy active and no captured OOM entries. The one sample during phase 1 showed Redis 3.395 MiB and MySQL 363.2 MiB, not peak load. Host had 13,898 MiB RAM; while the guest ran it had 2,174 MiB available and swap at 2047/2047; after shutdown it had 4,018 MiB available. `ops/vps/start-rehearsal-guest` requires 7,168 MiB available for its 6,144-MiB full guest plus 1 GiB headroom, so only the 1792-MiB `--offline-smoke` guest ran. No VM3 capacity or 24-hour load claim is made.
- **Fresh schema and remaining gates are blocked.** The merged manifest ends at `0223_agent_profile_submission.sql` (224 migrations). The rehearsal did not apply the merged fresh application schema; that needs a separately approved Database Authority target and operation. The existing host MySQL on `127.0.0.1:3307` serves the older `/mnt/data/listify-portable` worktree at `0222` and cannot substantiate the merged fresh schema. Full `pnpm db:authority:check` remains unconfirmed after its earlier timeout, and host `ops/vps/check-backup` was skipped because host `restic` is absent (the direct Restic round trip above ran inside the guest). No pinned MySQL 8.4 stack, fresh 0223 lineage, real deployed API, worker admission, alerting, restore under load or hosted acceptance has been demonstrated.

**Next objective and decision required.** Approve a separate disposable Database Authority scope for the fresh schema through `0223_agent_profile_submission.sql`, and a host meeting the 7,168-MiB available-memory gate with reviewed pinned images for application deployment, restore, rollback, worker and 24-hour load verification. No purchase, provisioning, DNS/TLS cutover, worker admission, protected database operation or production change is authorised by this record.

## 23 December 2026 · Merge recorded

PR #838 merged into `main` as `5d8947b5`, PR #839 as `3d5ce5ef`, PR #840 (launch evidence reconciliation) as `95a23107`, and PR #841 (portable VPS deployment preparation) as `2f4b3177`. The current integration baseline is `2f4b3177`. This records merge and the existing local acceptance evidence only. Production remains unavailable, D-008 remains unproven, and real provider delivery, bank settlement, hosted acceptance and separate paid GO remain outstanding. The unmerged-status statements in the dated sections below describe their original dates and are superseded by this merge record.

PR #841 merged the D-008 preparation at `51988080`: merchant Compose and attended rehearsal runbook, target and worker-admission guards, and backup, restore, rollback and staging checks. On the integrated branch, 82 targeted Vitest cases, `pnpm check`, `pnpm lint:tsnocheck-baseline`, `pnpm lint:check` (0 errors), offline `ops/vps/test-stack`, `ops/vps/check-backup` and `ops/vps/test-roll` passed. All executed PR #841 CI checks passed, including `Unit & Integration Tests` (24m21s); `Browser Journey (geography)` was skipped by its path filter. No live Docker daemon, guest boot, hosted acceptance, VM-sizing run, provisioning or deployment was performed; those remain separate approval gates.

## Objective

A real estate agent can discover Property Listify, register, verify,
complete onboarding, buy R499 Launch Access (90 days, manual EFT today;
Ozow primary once approved), publish listings, and receive/manage enquiries.

## 21 December 2026 · Integration review

**[PR #838](https://github.com/Doscoding187/real_estate_portal/pull/838) against #837 · Commercial NO-GO.** Edward approved integration review of `59bc212d`. Repository TypeScript identified two Agent preview callers passing an ignored prop. `39fe1dcf` removed only those arguments. No Agency product, billing behaviour, schema or acceptance fixture changed after local acceptance. The branch is pushed, open for review and unmerged. Agency remains closed at `6646f63e`. No production operation or paid invitation.

**Local gates.** `pnpm run lint:tsnocheck-baseline`, `pnpm run lint:check` (0 errors, 19,304 warnings), `pnpm run type-check` and `git diff --check` passed. The SQL and hook warnings in touched files refer to unchanged lines. No material defect established by the warnings or the recovered Redis teardown timeout. 129 checkout, policy and preflight tests and 12 preview tests passed. A database-free startup probe confirmed that toggling the process environment alone in either direction left the effective policy unchanged until reinitialisation. It admitted two Agent IDs when open and allowed settlement admission while paused. Reuse S4 and B04 below.

**GitHub.** [Initial CI](https://github.com/Doscoding187/real_estate_portal/actions/runs/50838777004) passed the database, geography, lint, place, image and application builds. Unit & Integration stopped on an outdated bare Services URL assertion. The test now checks the same-origin directory path and the three Agent attribution fields. 233 tests passed locally across 21 related client files. Require successful checks on the revised PR before integration.

### Edward’s inspection on the reviewed build

Use isolated synthetic accounts and separate Agent, reviewer and prospect sessions. Keep the real shopfront and customer funds out of this inspection. Record the build, redacted references, times and any blocking mismatch. The local [B04 script](../../e2e/b04/independent-agent-paid-mvp.spec.ts) supplies the repeatable journey. Include one return for correction during manual inspection.

1. Start at `/advertise/sell/agents`. Confirm R499 once off, 90 days from verified payment, registration consent and email verification. Save a partial profile, then complete and explicitly submit it. Only submission should enter `/admin/agent-approvals`.
2. Return a specific correction. Confirm a clear next step on the dashboard and `/agent/select-package`, no new invoice, and a working resubmission. Approve and check that publication remains locked.
3. Read the terms, request one correctly priced reference and check it survives reload. A payment notice leaves access pending. In `/admin/finance` reconcile the controlled receipt. Check one activation, correct dates, receipt and no duplicate term.
4. Submit a listing from `/listings/create`, review and find it in public search. Send a prospect enquiry and confirm the correct owner and listing in `/agent/leads`. Schedule a callback, sign in again and verify it persists and another agent cannot see it.

### Controlled first sale and D-008 handoff

- D-008 remains paused at `98d2d492`. Its current Caddy file forwards API traffic without an invitation gate. After separate authorisation, prove access isolation for the controlled exercise and denial from outside, including direct API access. Keep paid intake closed if isolation cannot be demonstrated. Use the merged build, fresh schema through 0223, worker, provider and recovery requirements in the [launch register](../architecture/launch-readiness-and-product-convergence/03-launch-register.md).
- For a separately authorised first customer, start paused with only `agent_launch_access` enabled and recorded release and approval references. In a staffed window confirm the only eligible verified, approved independent owner is the intended agent and hold additional approvals. If other eligible owners exist, require proven access restriction or stay paused. Invitations, legacy owner lists and old deadlines provide no enforcement. Never revoke existing approvals to simulate isolation.
- Only after paid GO, allow issuance under supervision. Re-pause immediately after one reference or on timeout, lost coverage or any discrepancy. The operator screen is read-only. Explicitly set `PAID_MVP_SALES_PAUSED=true` via the authorised release process and recreate every serving API instance with the updated environment. Drain old instances and reconcile in-flight references. Environment edits alone leave the startup snapshot unchanged. Verify the build, release, Agent-only selection, approval reference in operator status, and effective pause. Prove refusal of new requests via REST and tRPC with an eligible synthetic account under controlled acceptance. Check an existing invoice remains payable, Finance can settle, paid access and public discovery continue. Hold suspect settlements manually. Verify the pause again after rollback or restart. No timer closes intake.

## 21 December 2026 · Agent-first commercial candidate before integration review

**GO for founder inspection. NO-GO for paid invitations or spend.** Local application `f7421810` on `release/agent-launch-20261221` in `/mnt/data/task-worktrees/agent-launch-20261221`. At this checkpoint there was no product PR, push, deployment or commercial activation. The [Central Launch Register](../architecture/launch-readiness-and-product-convergence/03-launch-register.md) owns remaining release evidence. The [first-customer procedure](../architecture/launch-readiness-and-product-convergence/19-first-customer-operating-procedure.md) records actual stop-sale behaviour.

**Provenance.** GitHub [#837](https://github.com/Doscoding187/real_estate_portal/pull/837) and remote-tracking main agree at `6646f63e`, including [#817](https://github.com/Doscoding187/real_estate_portal/pull/817), [#825](https://github.com/Doscoding187/real_estate_portal/pull/825), [#826](https://github.com/Doscoding187/real_estate_portal/pull/826) and [#827](https://github.com/Doscoding187/real_estate_portal/pull/827). Local merge `19b998d3` includes the accepted Agent landing at `5b535392`. Checkpoint `f24a991b` preserves all 53 pending review-flow files, compared byte-for-byte with the earlier Agent worktree. The fresh rehearsal used that existing 0223 migration unchanged. Agency remains closed.

**Founder decision implemented locally.** Require professional approval for new independent Agent invoices, including renewals. The server locks the verified owner’s current profile before issuance after handling existing orders. Both the package page and workspace show the next review or correction action. No approval, submission or payment notice starts a paid term. We also reproduced rejection of Agent-only configuration in production-mode tests. The resolver and preflight now accept exactly `agent_launch_access` with release ID and approval reference, without admitting Agency, Developer or ads. Existing full-cohort configuration remains available for later authorised use. No live settings changed.

| Evidence on the isolated candidate | Result |
| --- | --- |
| Database Authority | Edward authorised only disposable MySQL `127.0.0.1:3307/listify_wt_agent_launch_20261221_c1a7dc07e108`, fingerprint `54f4822c655b301973190ec7d896f5c3d89e2161d607470e6acb56aa26ed5d1f`. Exact empty target preflight verified. Digest-bound migration/read-only roles, then runtime role. `pnpm db:authority:check` passed with 905 static tests before apply. Reviewed fresh plan `db380e3e8aad273854a0ec056abea0924e06894ed9f54e06b7a858fa6ce8aad8` matched all 224 names and checksums, 1,238 statements. One locked apply through 0223. Empty pending plan, zero differences, 47/47 checks enforced, no incomplete attempts. National Places, commercial foundation, reviewer and synthetic scenario prepared and verified. Search-to-Lead readiness passed before and after the journey. |
| Billing | `SKIP_DB_INIT=1 pnpm test:authority -- --no-file-parallelism server/__tests__/commercial-launch-access-s4.integration.test.ts` with focused name filter passed 15, excluded 9. Missing, pending, rejected, suspended and email-unverified cases produced no invoice or pending subscription. Approved owner received a R499 invoice. After rejection the same issued reference and submitted order remained usable. Verification activated one 90-day term. A blocked repeat request preserved it. Partial, excess, wrong reference, replay, competing reviewers and transaction rollback covered. |
| Customer journey | `pnpm test:browser:authority -- --config=playwright.b04-independent-agent.config.ts` passed 2/2. Landing, registration, consent, captured verification, explicit submission, blocked checkout plus direct HTTP 409 with valid purchase payload, professional approval without activation, invoice, notice with no term dates, verified payment and 90 days. Sale and rental publication, search, property contacts, CRM follow-up, Let, expiry and same-browser isolation passed. Local Redis timed out and reconnected during teardown. Retain 20 December single-market and direct-profile evidence within its earlier scope. |
| Focused checks | Database-free Vitest runs passed 246 and 140 cases with overlap. Focused TypeScript diagnostics on 21 files passed. ESLint reported 0 errors and 248 warnings including 3 unmatched Playwright files. `pnpm run lint:tsnocheck-baseline` and `git diff --check` passed. Full repository lint, type-check, build, all-suite CI and hosted acceptance remain outstanding. |

**Commercial hold.** Edward retains the final journey and Agent-only release decision. D-008 at `98d2d492` stays paused. APP-022 supersedes Azure recovery. The production API is unavailable. Synthetic legal copy, captured mail and controlled EFT inputs do not establish real delivery or bank settlement. No protected database was accessed. Do not invite or take money until hosted acceptance and separate B18 approval.

## 21 December 2026 · Explicit professional review

**P1 closed in isolated acceptance.** Registration and saving progress previously produced the same pending status as submission. The setup wizard now requires explicit submission. The server checks verified agent ownership, name, phone, canonical coverage, photo and the existing 80% completion threshold. Review, inbox totals and direct decisions use the same rule. Locked decisions preserve suspension and existing approvals. Changed pending details and rejection clear the marker. An unchanged retry keeps the submission time. No historical pending row is backfilled.

At this earlier checkpoint the guided path was profile → submit → approval → Launch Access. Invoice admission still permitted payment before approval. The later founder decision above supersedes that behaviour. No billing, membership or publication rules changed. Nandi’s synthetic term remains untouched. The accepted landing page and registration work are preserved.

- Across focused runs, 152 distinct tests passed for review, dashboard, admin controls, package selection and paid access during a sales pause. These used simulated rows or no database. The migration manifest, tree, lineage and local account plan checks passed. Database Authority passed 905 static tests before migration. The 29 affected static checks passed again after aligning the Drizzle column order with the applied SQL.
- Edward approved only the isolated worktree target. Applied `0223_agent_profile_submission.sql` with digest `ae91d6bd1aed751be9cbe869db8f60583f9075db079aa97daf17d1169c33aff0`. Ledger head 0223, no incomplete attempts, zero schema differences and all 47 constraints enforced. The initial congruence check found a column order mismatch. Corrected the Drizzle declaration and generated inventory without additional SQL.
- Profile lifecycle integration passed 2/2 on MySQL. Verified that incomplete and unsubmitted profiles stay out of the reviewer queue and inbox, direct approval is refused, a duplicate submission keeps its timestamp, edits require resubmission, eligible rejected profiles can return for approval and suspension is preserved. Approval did not grant a paid term.
- Governed B04 browser cases passed 2/2. Covered registration, explicit review and approval, simulated EFT and 90-day activation, sale and rental publication, enquiries, follow-up, viewing, Let, expiry and same-browser account isolation. The first run reached finance review and failed a locator because the finance dialog occluded the banner in the accessibility tree. The corrected test passed. No real bank transfer or outbound verification email was used.
- A read-only comparison confirmed Nandi’s 80% profile, onboarding step and active term through 21 March 2027 were preserved. Opened Nandi’s dashboard in visible Chrome at http://localhost:5177/agent/dashboard. It shows profile setup in progress, active Launch Access and the next action to complete her profile. The localhost hostname keeps the frontend and API on the same site for session cookies. The hold on commercial and production launch continues.


## 20 December 2026 · Agent commercial landing redesign

**Founder accepted the redesigned acquisition page and bounded refinements on 20 December 2026.** Replaced the Agent acquisition page with the supplied bright, photography-led visual direction, using optimised responsive WebP assets. Added contextual Agent navigation with marketplace-home return, section anchors, sign-in and registration/package routes. The generic navigation component is reusable; only the Agent page is wired. Existing marketplace navigation and commercial authorities remain in place. The open page displays catalogue-backed Launch Access; loading, closed and unavailable states retain their existing safeguards and use the same visual system. Copy distinguishes supported workflows from sample UI and makes no placement, enquiry or sales guarantee.

- Final visible Chrome inspection: desktop 1440×1000 and mobile 390×844; no horizontal overflow. The hero photograph now bleeds to the viewport edge with a soft left fade on desktop and top fade on mobile; image crop and enquiry notice remain legible. The supplied neighbourhood cover is optimised to `agent-profile-cover.webp` (1440×617, 298 KB) and used in a microsite preview showing supported role, service area, focus, inventory and contact options. The dashboard preview now follows the real Today/Inbox/Listings/Calendar workspace, glance metrics, priorities, schedule and listings, with sample data clearly marked and simpler framing. Pricing pairs the catalogue card with the three account/profile/EFT steps.
- Responsive commercial navigation exposes its Agent sections and auth actions; sticky-header anchors, including Pricing, land below the header. The primary registration CTA reaches the ordinary Agent account dialog with `next=/agent/select-package`; unauthenticated package access returns to that registration journey. No account, payment or entitlement was changed during this inspection.
- `pnpm exec vitest run client/src/pages/advertise/AgentProductLandingPage.commercialTruth.test.tsx`: **8 passed**. Chrome DevTools showed the accepted page at its opening screen in desktop mode. The walkthrough now resumes at registration; no design reopening, push, merge or deployment is authorised by this acceptance.

## 20 December 2026 · Integrated acceptance result

**Ready for founder inspection. Hold public marketing, paid intake and production launch.** Tested the exact migrated combined target `listify_wt_agent_convergence_20261219_619bd206f2a7` at 0222. Edward's scope covered the approved legal bundle, national Places, commercial foundation, reviewer, synthetic Search-to-Lead scenario and governed journey writes and cleanup. The approved legal bundle `property-listify-legal-2026-11-07.1` was installed and verified within its window. Canonical Places (nine provinces), the R499 Agent Launch Access foundation, reviewer and scenario all verified. The contained scenario verifier required `NODE_ENV=test APP_ENV=test`; the development-mode invocation refused and the test-mode rerun passed. Search-to-Lead readiness passed before and after acceptance.

- **Mixed-market browser — 2/2.** `pnpm test:browser:authority -- --config=playwright.b04-independent-agent.config.ts`. Registration and legal consent, controlled verification, onboarding and approval, R499 EFT notice and reviewed 90-day activation, sale and rental submission and review, searchable public listings, attributed buyer and tenant leads, replay, stored CRM actions and rental viewing, public Let withdrawal, expiry and retained history. A second case switched between accounts in the same browser and verified the unpaid draft gate and no carryover. The browser also used a mobile viewport for rental authoring. Email was captured locally, bank receipt and term expiry were controlled, and media used the local adapter.
- **Sales-only and rental-only persisted API — 2/2.** `integration.agent-launch-journey` uses the existing canonical plan with synthetic active terms, explicit single-market profile focus and authorised test cleanup. Verified publication and agent discovery, buy/rent property capture, notification, callback completion, scheduled viewing, expiry, Sold/Let and withdrawal against both stored listing and public projection. Browser checkout was exercised in the mixed-market case.
- **Four no-stock relationships and general — 5/5.** `agent.dashboard-showings.smoke` verified buyer, seller, tenant and landlord purpose, original message, referral surface, replay rejection on changed purpose, owned CRM read, callbacks and second paid-agent denial. The general control reached a viewing. Both suites ran through `SKIP_DB_INIT=1 pnpm test:authority` with no migration initialization.
- **P1 closed at `8bf3a302`.** First B04 failed after reopening a complete rental draft. Hydration included legacy sale pricing columns, which caused publish validation to disable Next. Restore the selected intent's pricing from the existing pricing contract. The 27 persistence tests, six pricing contract tests and both rerun browser cases passed. Focused ESLint reported zero errors and 333 warnings. Whole-project CI and founder inspection remain pending.
- **Evidence boundaries.** Separate end-to-end browser checkout for each single-market focus and typed seller/landlord submission through the public browser form were outside the browser run. The latter purpose and custody were proven through the persisted API. Live provider delivery, real bank settlement, public production traffic and a paying customer remain unverified. No open P0 or P1 application defect was reproduced by the final scoped run. D-007, shared release and commercial GO remain required before paid opening.

## 20 December 2026 · Integrated acceptance preflight

- **Product readiness — pending persisted acceptance.** Checkpoint `4a9aee982` is intact through `a2ea7957`. Remote main was `6f8a71f1`. The governed service reports available on 127.0.0.1:3307. On its own worktree the earlier EFT database `listify_wt_agent_eft_20261214_7e129db35edf` connects, reports exact ownership, congruency, billing foundation ready and no incomplete attempts at 0218 (219 migrations). Its reference and scenario readiness were unevaluated. This is historical EFT evidence. The combined worktree requires 0222 (223 migrations) and its own isolation.
- **Combined target created.** Edward's creation-only approval authorised `pnpm db:worktree:create`. Confirmed the exact local operation, target and registered worktree before execution. Creation returned `changed: true` for `127.0.0.1:3307/listify_wt_agent_convergence_20261219_619bd206f2a7`, fingerprint `1239d443a326c18435ac629604f47a8c37430663954d1192b4a60e82d0fcdf3b`. Read-only identity preflight verified ownership profile, zero schema objects, no planned-account conflicts and MySQL 8.0.46 authentication metadata. The normal app-side status cannot connect until roles exist. The separate EFT database still reports ready, congruent and without incomplete attempts. This milestone performed only creation and read-only checks.
- **Verification.** B04 Playwright collection lists two cases. The authority-wrapped collection stops before startup with missing private credential storage. With `SKIP_DB_INIT=1`, `contract.listing-lifecycle.test` and `localWorktreeAccountProvisioning.test` passed 48 and 5 checks respectively with test doubles. The joined B04 case uses mixed focus. Its second case checks an unpaid same-browser account switch. Continue with the paid single-focus cases, four typed no-stock enquiries, paid custody, fresh sign-in, and explicit Withdrawn, Sold and Let checks once the target is ready. No new persisted scenarios ran.
- **Pre-migration identities and plan verified.** Edward authorised the pre-migration phase for the exact combined target. Only migration and read-only roles were created, grant-verified and activated. The read-only role has SELECT within that schema. Owner-only directories (0700) and role records (0600) were confirmed. The read-only migration plan digest is `1a8d361f1a94db4193f5653b73cfd37777e69b9b6e5b6284bb2f3485e9c1b08c`. All 223 ordered migration names and SHA-256 checksums match manifest `03c432f7262df96da3b3fe52d86fc12d6a676d6733ae48da9d0b14404813bf16`, with 1,237 statements from fresh through `0222_create_agency_specialisations.sql`. Planning opened no migration lock and found no incomplete attempts. Edward authorised application on the exact local target. Rechecked the approved digest, ownership, empty ledger and all migration checksums, then applied the plan once under the migration role.
- **Migration applied and independently verified.** The runner proved lock ownership and applied 223 migrations. The read-only ledger matched all 223 ordered names and checksums through `0222_create_agency_specialisations.sql`, with 223 succeeded attempts and no incomplete attempts. Physical congruency found zero differences and check constraints enforced. The empty-schema preflight reports the expected existing objects and initial roles at this stage. Its runtime-specific checks found zero collisions for `plrt_1857fcd699eb7bbdbfe1_v001@127.0.0.1` and no runtime credential record. The identity plan remains `1d8036898a505739b2bc8ec0750debeeb2237d36f63a0406c23b222e6206d380`. Edward then authorised the post-migration runtime role for this target.
- **Runtime role verified.** Post-migration provisioning created and activated only the approved runtime role. An independent read-only login and grant check confirmed the exact database, table-scoped grants and no global privileges beyond USAGE. Private directories are mode 0700 and runtime records are mode 0600. The database connects with exact ownership, head 0222, schema congruency and no incomplete attempts. Search-to-Lead application readiness awaits canonical Places, the commercial foundation and acceptance scenario. The legal pointer is empty. Consolidated local preparation scope is `db:places:prepare-national`, `db:foundation:prepare`, the exact approved legal bundle via `db:legal:release:apply` with a current named plan and target acknowledgement, `db:ple-reviewer:prepare` and `db:scenario:prepare`, followed by matching verifiers and readiness. The reviewer password is already configured privately. B04 and the focused database-backed test runs write synthetic business rows under the exact target and require explicit scope in the next approval. No fixture writes or application startup occurred under runtime approval.
- **Commercial demonstration — offline preview available.** Founder inspection remains open. **Public marketing and intake — hold.** **Production — hold.** D-007 and the shared commercial release gates still apply. Product checkpoint and production state are unchanged.

## 20 December 2026 · First payer and client follow-through

**HOLD paid opening.** Rechecked remote main at `6f8a71f1`. The same local branch and worktree continue from `d80a018c`. Checkpoint `4a9aee982` is unmerged and awaits founder inspection. The [Agent Operating System](<obsidian://open?vault=Property%20Listify%20OS&file=02%20-%20Product%20Engines%2FAgent%20Operating%20System>) owns the five outcomes, South African evidence, sales and rental use cases, and the distinction between collecting a payment and demonstrating a real new client served. The P0 and P1 assignments below still apply.

- **Offer accuracy.** `App.tsx` wraps the wizard in `AgentListingAccessGate`. Its unpaid state blocks entry even though the underlying wizard has draft mechanics. Removed agent pre-access drafting promises across acquisition, role selection, help, preview, plans, dashboard and settings. Neutral preparation copy, unchanged activation policy. The selected audience's enabled product no longer displays the preparation notice on the plans page. The agent offer explains pre-listing contact, sale and rental enquiries and follow-up. The existing catalogue still controls price, term, limits and benefit labels. Review those labels and the public partner preview against approved marketing claims before opening.
- **Returning to work.** `LeadPipeline` used a generic next action on reopen, even with a saved reminder. A contact attempt could then overwrite the intended step. Restore the pending action, retain it across a date change and clear the suggestion on completion without overwriting an edited contact field. For explicitly declared seller and landlord enquiries in New or Connected without linked inventory, prioritise the callback and omit the showing and buyer offer checks. No inference, change of stage, new owner workflow or change of custody, storage or entitlements.
- **Verification.** Nine failing assertions reproduced the copy and conversation issues before correction. Used `SKIP_DB_INIT=1 pnpm exec vitest run --no-file-parallelism`. The client run with `AdvertiseWithUs.commercialTruth AdvertiseSellPage.commercialTruth AdvertiseAgentJourneyPreviewPage.commercialTruth AgentProductLandingPage.commercialTruth AgentPackageSelection.test SubscriptionPlans.test AssistedOnboardingRequestPage.test LeadPipeline.test AgentListingAccessGate` passed 58. The rerun of `LeadPipeline.test SubscriptionPlans.test` passed 11 replacing nine after two extra cases and a product key fixture correction. **60 distinct client tests in those nine files** and **29 commercialActivationPolicy.test tests** passed. The earlier wider 70-test run also passed with an AgentLeads React act warning. Runs overlap each other and the prior milestone.
- **Preview.** [Open the offline review](file:///mnt/data/Agent-Commercial-Review-20261220.html). Real landing and lead components, sample catalogue and records, simplified styles and shell, no live navigation or saving. Chromium verified preparation, enabled offer, seller, landlord, buyer, tenant and general at 390 and 1366 px, 14 checks. The paid hero previously ended above the price at 1280 and 1366 px. Confirmed price and illustration fit vertically after allowing content height at 1280, 1366, 1536 and 1800 px. This verifies rendering only.
- **Checks and limits.** Focused TypeScript diagnostics on the 16 files plus `vitest.client.setup.ts` found a missing product key in the plan test and then passed after correction. `pnpm exec eslint` on the change gave 121 warnings, zero errors. `pnpm run lint:tsnocheck-baseline` and `git diff --check` passed. Full project checks, build and CI remain pending. No database operation, external marketing, payment, push or deployment.
- **Next acceptance.** On the approved isolated target below, carry the same action and due time from Tasks into a freshly authenticated conversation. Verify rescheduling without a replacement note, completion, storage and queue removal. Keep the general, buyer and tenant viewing controls. Check the enabled, unavailable and paused public paths including catalogue wording. Preserve the existing B04, single-market, mixed, isolation, expiry and release gates. An observed custody or entitlement failure stops acceptance immediately.

## 19 December 2026 · Independent agent launch decision

**Hold paid opening.** The [product authority](<obsidian://open?vault=Property%20Listify%20OS&file=02%20-%20Product%20Engines%2FAgent%20Operating%20System>) owns the journey, claims and priorities. This report distinguishes the earlier stored behaviour from the local changes awaiting review.

- **Merged baseline.** Fetched and rechecked `origin/main` at `6f8a71f1` (#836). #817, #825, #826 and #827 are ancestors. The December 12 B04 two-case MySQL run, December 14 S4 finance run and December 15 #826 MySQL CI remain valid for their recorded scope. They establish controlled activation, publication of sale and rental inventory, attributable property and general profile enquiries, callbacks, linked viewings, custody isolation and expiry controls across those runs. They do not establish the combined revision or provider delivery.
- **Unmerged.** `/mnt/data/task-worktrees/agent-convergence-20261219`, `fix/agent-convergence-20261219`. Local checkpoint `cca62468` brings forward existing workspace `08a5347e` including rental parity, corrected filters, Services context and the mixed B04 extension. `fe582513` is the focused correction. No product PR, push, production operation, real payment or change to plan, database or credentials.
- **Correction.** The original form sent only editable prose for the visitor's purpose. A visitor can now select, change or clear buy, sell, rent or let. The server permits this only for a direct agent enquiry. It writes a system note to the existing `lead_activities` inside the lead and delivery transaction. The typed choice is compared on replay and read in batches after custody filtering. The message, source, consent and payment authority remain separate. No inferred purpose or historical backfill. CRM, Today and follow-up filters use the declaration when there is no property. An owner can be called with no listing. Property classification remains inventory-owned.
- **Two other breaks.** The microsite previously offered the inline form even for an ineligible profile. Both forms now require affirmative eligibility. Direct slug lookup still permits an approved profile with contact links and no online intake. Withhold full-page takedown claims. The paid landing now describes the real “I’ve paid” notice and finance verification. The notice uploads no proof file.

### Local evidence and limits

All Vitest commands used `SKIP_DB_INIT=1 pnpm exec vitest run --no-file-parallelism` with these filters. Storage and commercial inputs were simulated. The initial purpose run reproduced 11 failures and the unavailable form checks reproduced two more. Final distinct total **517 passed**, including 298 server/shared and 219 client.

- 20 server/shared files, 298 passed — `publicLeadCaptureService.contract agent.lead-gate agent.lead-response-summary agentLaunchAccessStatus contract.agent-onboarding-journey contract.agent-public-profile contract.agent-public-inventory contract.agent-continuity contract.agents-serving-location agentLeadAccessGate commercialActivationPolicy commercialCatalogService.agent recordLaunchPaymentByReference leadTransitionService rentSearchContract rental-terms-contract agentPublicProfileService.canonicalAreas authRoutes.registrationRoles`.
- 16 client files, 211 passed — `AgentMicrosite.test AgentProfileEnquiryDialog.test today/workspace.test Agents.test.tsx agentDiscovery.test AgentDashboardOverview.test AgentLeads.test AgentProductivity.test AgentSetupWizard.test AgentPackageSelection.test AgentListingInventoryCard.lifecycle AgentListings.presentation ShowingsCalendar.test AgentAnalytics.test AgentServicesReferral.test AdvertiseAgentJourneyPreviewPage.commercialTruth`. The later `AgentMicrosite.test` run passed 33 replacing 31. `AgentProductLandingPage.commercialTruth` added six passes on the actual public route.
- [Offline component preview](file:///mnt/data/Agent-Profile-Enquiry-20261219.html) exercised the actual inline form, conversation list and filters with an in-memory transport. Chromium at 390 and 1366 px edited each of the four purposes' messages plus general, verified the matching queue and checked document width. All ten passed. The preview uses sample data and simplified styling. No session, API or persistence proof.
- `pnpm run lint:tsnocheck-baseline` passed. `pnpm exec eslint` on the 17 correction files reported 231 warnings, zero errors. Focused TypeScript compiler API diagnostics passed for 11 runtime files. A wider check found missing test environment types and nullable fixture IDs. After adding fixture guards, all 17 files plus `vitest.client.setup.ts` passed under the project compiler options. `git diff --check origin/main..HEAD` passed. Full `pnpm run lint:check`, `pnpm run type-check`, build, database authority suite and CI remain unrun on this candidate. The local machine experienced heavy memory pressure during focused checks. Repeat ordered gates before push.

### Remaining work in priority order

1. **P0 external.** D-007 remains blocked. No live testing. Release Engineering and Edward must clear applicable Central Launch Register gates and record agent-only admission. Rehearse the B14 founder-operated queues via `/admin/agent-approvals`, `/admin/finance` and `/admin/review/:listingId`, including exception handling and pause. Confirm legal, catalogue, entitlement, bank and provider readiness on the admitted artifact. No change to launch authority here.
2. **P1 acceptance.** Use the 20 December integrated acceptance preflight above for the exact local authorisation and migration sequence.
3. **P1 acceptance continued.** After readiness, run `server/__tests__/agent.dashboard-showings.smoke.test.ts` (four new no-stock cases plus general), `server/__tests__/integration.agent-launch-journey.test.ts` and governed `e2e/b04/independent-agent-paid-mvp.spec.ts`. The smoke cases check a second paid agent, a fresh API read, replay and a callback. They do not reauthenticate a browser. Extend paid single-focus browser controls alongside mixed, retain controlled verification mail and finance and require sign-out, owner-only history after reload, one notification and one lead per request, correct monthly terms and Let removal. Inspect with Edward before frontend integration. Stop on incorrect custody or unpaid access.

## Historical evidence by milestone

### December 12 baseline

- **Branch:** `feat/agent-mvp-journey-20261212` (base `cf132d78`), **merged**
  via PR https://github.com/Doscoding187/real_estate_portal/pull/817
  (merge commit `d89b1313`, full CI green). Canonical preview refreshed to
  merged main and verified healthy. Production untouched.
- **Acceptance DB (disposable, preserved):**
  `listify_wt_agent_mvp_20261212_e854b819d17b`, head
  `0218_sl_place_publication_lifecycle.sql`, schema-congruent.
- **Legal:** bundle `property-listify-legal-2026-11-07.1` (founder-approved
  2026-11-07) installed and verified active on the acceptance DB only.
  Production installation remains a separate governed release act.
- **Production:** still unavailable (Azure billing/subscription Disabled,
  D-007). Nothing in this workstream changed production.

## Completed implementation

- Funnel: registration intent preserved through verification (`next`
  carried + validated), role-selection/catalog/capability CTAs land on
  registration, duplicate/unverified recovery, package-selection Exit
  logs out, preparation copy corrected.
- Email: deployed registration fails closed before account creation when
  transactional email is unconfigured (no stranded accounts); honest
  local delivery mode surfaced.
- Commercial authority: single runtime activation policy for all public
  surfaces and agency billing (compile-time flag removed as authority).
- Legacy `subscriptionRouter` fake-success stubs fail closed.
- Onboarding: persisted step restored; unsaved-skip guard; exit warning.
- Directory/microsite: enquiry-eligibility aligned (completeness +
  paid entitlement via one shared loader); microsite exposes
  `acceptingEnquiries`.
- Dashboard: dead Integrations tab removed; account notifications work
  before activation (lead content stays gated server-side).
- Leads: agency-only enquiries now notify agency admins in-transaction
  + agency mailbox email; rent `maxBathrooms` threaded to the engine.
- Database Authority: legal-release operations bound to local roles;
  migration-role legal-table installer grants declared in the account
  plan + `identity:grant-align` for existing worktrees.
- Test harness: ple-reviewer fixture runs as demo-seed (runtime);
  B04 runtime passes Redis URL through; B04 spec aligned to current UI
  (legal checkboxes, notice flow, finance dialog, location combobox,
  lead workspace, expiry semantics).

## Verification evidence (2026-12-12, acceptance DB)

- Search-to-Lead scenario prepare/verify: PASS (discovery, enquiry
  custody, tenant isolation, negative fixtures excluded).
- B04 Playwright (authority wrapper): **2 passed** — full journey
  registration → legal → verify (governed sink) → onboarding → approval
  → invoice → EFT notice → finance approval → 90-day entitlement →
  sale+rental listings → approval/publication → discovery → enquiry →
  lead follow-up → expiry locking; second test: unentitled draft gate +
  cross-account isolation.
- Live API probes: legal endpoint serves approved bundle; register 201
  + duplicate 409; verify redirects to intended `next`; onboarding step
  persists (1→4); agency-only enquiry notifies agency admin.
- Mobile viewports (390×844): acquisition, agent landing, registration render.
- CI-equivalent gates: type-check, lint baseline + check, diff check pass.
  Focused suites: ~380 tests across auth, commercial, leads, profiles,
  dashboard during development. Full PR CI: all checks pass (incl.
  Unit & Integration Tests, 29m27s) after review corrections for
  `emailDelivery` assertions, membership-scoped enquiry eligibility,
  and wizard restore cursor.

## Decisions and boundaries

- Launch Access unchanged: Agent R499 / Agency R999 / Developer R1,499,
  90 days, no auto-renewal, not VAT registered at Nov-2026 approval.
- Refunds per approved Terms (full refund pre-activation by default;
  individual assessment after; no blanket no-refunds).
- Ozow: intended primary channel after merchant approval; requires a
  **new** legal version + approval before go-live. No Ozow code, schema
  migration, or credentials in this candidate.
- October customer-copy draft is historical; November bundle supersedes
  it for legal wording (see clarification in that file).

## December 12 blockers and next objective at that time

- PR #817 merged 2026-12-12; canonical preview runs merged main.
  Next: production recovery workstream (Azure billing, legal
  installation on production targets, Resend config, `PAID_MVP_*`
  arming, real EFT details) — all founder/operator acts, not code.
- Ozow staging integration once merchant approval lands.
- Deferred P2/P3: invoice PDF, file-proof UI (notice-only today),
  browser-recovery media-token expiry, lead-email retry, historical
  router retirement, SEO depth.

## 2026-12-14 — EFT review integrity (local candidate only)

**Unmerged, no PR or deployment.** Branch `fix/agent-eft-20261214`, source
`9f88e6f4` on fetched origin/main `b53f8e99`. Preserve R499 / 90 days
and the existing finance gate. Prevent a payment review from leaving an
agent with no balance to pay and no active term.

- P1 reproduced in mocked service review. A partial decision could accept
  the entire balance. Reject it before verification so finance can approve
  the correct amount explicitly. Genuine short payments stay partial.
- P1 reused non-notice payment references could change before failed review.
  Write the explicit reference with verification under the existing lock.
  An idempotent review result now signals conflict to the recording caller
  without logging another receipt. Invalid calendar dates fail validation.
- Verified 53 tests across recordLaunchPaymentByReference, locationBillboardBilling
  and billing.provider-independent.contract on the updated base. Mocked
  storage and simulated replay only. No live mail, settlement, SQL changes,
  migration or seed. Database Authority status reported disposable-worktree,
  application not-ready. Authority review was performed after initial edits.
- Next prove two reviewers, partial then exact remainder, notice/reference
  races, rollback and one entitlement against authorized isolated data.
  The recording audit still follows the review transaction. Do not infer
  exactly-once processing for separate deposits. No pricing decision needed.
  D-007 and operator approvals still apply.
- Static checks passed: pnpm run lint:tsnocheck-baseline, pnpm run lint:check
  (warnings, initiated before origin advanced), final changed-file ESLint,
  pnpm run type-check and git diff --check. Repeat full lint on a stable
  candidate before push. No browser or database integration suite run.

## 2026-12-14 — Payment to productive workspace, verification candidate

Branch `fix/agent-eft-20261214`, origin/main 818f94b8 incorporated by
9509e0b8. Local only, no push, PR, integration or deploy. This supersedes
the earlier post-transaction receipt limitation. Database Authority consumer
review, status, service check and identity plan preceded edits. Exact owned
disposable target listify_wt_agent_eft_20261214_7e129db35edf on 3307,
service available, application not ready. No provisioning or data change.

- 032df1ed writes the by-reference recording audit inside locked settlement,
  using the reviewer and confirmed date. Keeps preparation separate. Mocked
  receipt failure propagates. Separate deposits still need reconciliation.
- 2267677d corrects the shared package and dialog payment panel. A R100
  credit leaves R399 payable even after reissue. Withhold transfer instructions
  on inconsistent amounts. Ten new client cases failed before correction.
- Candidate 2267677d passed pnpm run lint:tsnocheck-baseline, pnpm run
  type-check, pnpm run lint:check (warnings), git diff --check origin/main HEAD.
  Sequential rerun after interrupted checks. Vitest client PlanGateDialog and
  AgentPackageSelection 57 passed. Server recordLaunchPaymentByReference,
  locationBillboardBilling, billing.provider-independent.contract and S4
  55 passed, 22 DB cases skipped. Chromium isolated sample panel at 390 and
  1280 px showed the balance or blocked state without horizontal overflow.
  No complete browser journey, real bank or provider verification.
- Pending direct Edward approval (Chief of Staff coordination optional): worktree creation, both local identity
  phases and grants, reviewed fresh migrations through 0218, synthetic legal,
  account and billing fixtures with scoped cleanup. No shared target.
  After authority verification run pnpm test:authority -- --config
  vitest.server.config.ts server/__tests__/commercial-launch-access-s4.integration.test.ts
  -t "agent EFT reconciliation" and require execution, not skip. Prove late
  rollback, one receipt per deposit, winning reviewer and a single 90-day
  term under competing approvals. Founder payment UI review before push.
  Recheck integrated B04 after clearance. D-007 still blocks live release.

## 2026-12-14 — Isolated MySQL verification passed

Supersedes the pending database approval and S4 skip above. Local branch
`fix/agent-eft-20261214`, candidate `4dfaf95e` includes origin/main
`818f94b8`. No push, PR, merge or deployment. Founder acceptance of the
payment UI is still needed before push. Production remains blocked by D-007.

Edward authorized the exact local worktree target above on port 3307.
Target fingerprint prefix 90000ee8cb0df036. Verified identity digest
`99b557b14fec34f34b97c8cf827408bf37a43181e83c5a9013d3c6ea6fd5fe6c`
before both phases. Fresh plan and applied digest
`b2289fb439ce5650b8efd890a90b767d9b87ff0028dd24096973690b1e989510`.
All 219 ordered names and checksums matched through 0218. Congruency
reported zero differences. Scoped runtime grants and billing foundation
verified. No geography or general scenario seed. No disposal.

The first run passed the money assertions but failed teardown on denied
DELETE of user_legal_acceptances. S4 now opts into verified synthetic
release reuse on disposable worktrees only. A different active release
fails closed. CI cleanup is unchanged. Test billing and account cleanup
passed. The synthetic release, pointer and immutable acceptance history
remain on this database. No grant expansion or production contact.

Two successful 14-case runs on the final source, one repeated at committed
HEAD. Nine unrelated S4 tests excluded by name. A forced exception after SQL
writes and before commit rolled back the receipt, payment, invoice and
entitlement change. R100 remained unentitled. Two operators prepared the
same R399 remainder and one won. R499 settled, one attributed receipt per
deposit, one 90-day activation, no replay extension. Covered notice retry,
wrong reference, foreign ownership, correction, excess and notifications.
This does not establish live bank settlement, email delivery or a race
between first notice arrival and manual entry.

Reproduce on the authorized target only:

```sh
pnpm test:authority -- --config vitest.server.config.ts server/__tests__/commercial-launch-access-s4.integration.test.ts -t "agent EFT reconciliation|accepts a no-attachment agent notice|keeps new access inactive|accepts a second EFT|rejects foreign-owner|returns a rejected Launch|keeps an unreconciled|notifies an agent"
```

Final checks passed on 4dfaf95e. pnpm run lint:tsnocheck-baseline, pnpm run
lint:check (0 errors, 18235 warnings), pnpm run type-check, git diff --check
origin/main HEAD, 57 focused client and 54 server unit/contract tests. No
full CI or B04 rerun. After founder approval, push for review and CI, then
follow the newly activated agent through first publication and enquiry.

## 2026-12-14 — First listing to first opportunity

Edward accepted the payment interface and isolated verification. [PR #825](https://github.com/Doscoding187/real_estate_portal/pull/825) merged at 4b2c80c1 with CI Pipeline and Frontend Build Guard green.

Local dashboard candidate af25849b on feat/agent-first-opportunity-20261214 prioritizes new enquiries even before first publication, surfaces rejection feedback, resumes drafts, distinguishes pending and live inventory, and offers retry on failure. Lapsed access hides cached workspace records. See AgentDashboardOverview.tsx and agentListingProgress.ts.

45 focused tests passed. Seven synthetic states at two widths passed navigation or retry checks. The standalone preview demonstrates destinations only. Authenticated publication through enquiry and follow-up remains unverified. Inventory guidance uses a bounded 24-record query. Obtain founder interface acceptance and complete final candidate checks before push and PR.

### 2026-12-14 — Today workspace, local 9ff01553

Edward rejected the standalone overview without navigation. The full shell now includes the sidebar, tasks and mobile shortcuts. Today replaces the large banner with filterable priorities. Open pipeline records supply follow-up dates. Terminal leads and invalid dates are excluded. A new enquiry and rejected property can appear together. Referral tools follow core work.

Type-check, changed-file ESLint and 56 focused tests passed. Chromium checked eight synthetic states at 390 and 1280 px and busy accounts at 320, 768, 1024 and 1440 px without horizontal page overflow. Offline HTML switched scenarios. These previews show destinations, not authenticated operations. Confirm founder acceptance before push. Then verify CRM persistence, listing recovery and enquiry delivery on an authorized target.

### 2026-12-14 — Today, local cd7ab275 on feat/agent-first-opportunity-20261214

Edward requested a connected workspace and clearer code ownership. This candidate supersedes 9ff01553 for review. Unpushed, no PR or deployment. Public discovery is separate.

- AgentDashboardOverview owns session gates, server queries, setup and retries. The today/workspace.ts module derives priorities and appointment context from tRPC output types. Priorities, Agenda and Portfolio render the views. The skyline is decorative. No sample accounts or invented measurements enter application code.
- Each enquiry opens its own CRM record. CRM follows query changes even from Insights. Won, closed and lost remain inspectable outside active work. Active properties link to the CRM by public property ID. Authoring IDs stay separate. Search and weekly agenda resolve appointment labels from already authorized records when the showing has only IDs. Today stays pinned when browsing another week. Booking carries the selected day.
- Existing boundaries remain. The dashboard reads up to 24 rows per inventory feed. Search covers up to 50 active property records. Missing context falls back to a generic viewing. No changes to payment, permissions, storage or backend APIs.

Verification on the revised code
- 77 client tests passed in 11 suites. 64 mocked server and static contract tests passed with SKIP_DB_INIT=1 (lead gate, showing compatibility, presence proof and governance). No database operations. Existing React act warnings remain in test output.
- Changed-file ESLint, lint:tsnocheck-baseline, git diff --check and focused TypeScript compiler diagnostics for the 11 changed runtime modules passed. Stopped pnpm run type-check under host memory pressure. Full type-check, repository lint, build and CI outstanding.
- Isolated Chromium preview exercised eight states at 390 and 1280 px and busy accounts at 320, 768, 1024 and 1440 px. No horizontal page overflow or page errors. Checked stage selection, follow-up target, week navigation, booking link, search result, drawer, recovery routes, retry and offline switching. Navigation is intercepted. No authenticated persistence claim.

Next objective — founder review of the full shell, then complete candidate checks before push. On a separately authorized isolated target prove one profile enquiry, CRM response, reload, follow-up and viewing, including a second agent denied access. Production remains blocked by D-007.

### 2026-12-14 — Connected daily work, local 13bb3054

Branch feat/agent-first-opportunity-20261214 on 4b2c80c1. Edward endorsed the Today design direction. The new interface awaits his inspection and explicit acceptance before push and PR. [Interactive review](file:///mnt/data/Agent-OS-Connected.html) uses the application components with an in-memory API. Reload resets the sample records. Navigation outside Today, Leads & CRM, Tasks and Calendar stops at the preview boundary.

- Tasks and Today use the same open stages, UTC timestamps and local due-day rules in today/workspace.ts. The list includes future callbacks beyond the former capped feed. Agents can open a client, record an outcome or retry a failed read. A separate notification acknowledgement leaves the follow-up alone.
- CRM defaults to a phone-friendly conversation list with an optional board. No inferred interest badges. ShowingsCalendar offers compatible CRM records based on canonical property or listing IDs and opens linked conversations. Standalone bookings keep the visitor name. Linked names come from the authorised pipeline. Both booking paths refresh the affected records.
- P1 stale completion protection in agentRouter.ts requires the original due time in both clients and checks it alongside agent, affiliation and open status at write time. A mismatch rolls back without a completion entry. A contact log with no schedule change omits the due field. The complete note stays in activity history with a 255-character summary on the lead. Older open clients must refresh. Matching uses second precision and cannot distinguish two edits retaining the very same due time.
- Database Authority consumer-only verification. Reviewed the entry, playbook, policy, exception register and canonical drizzle/schema/leads.ts. pnpm db:authority:status identified manifest 0218 and a disposable worktree context. No database targeted or connected. Credentials, applied head, readiness, plan, attempt, approval and release are inapplicable here. No schema, seed or production change. The previous EFT permission is specific to its own worktree.
- Verification passed for 84 client cases in 12 suites and 69 server cases in four suites with SKIP_DB_INIT=1. The mocked router exercises SQL predicates, zero-row conflicts, audit behaviour, note length, custody gates and visitor visibility. Chromium completed Tasks → CRM → completion → Viewings → CRM history → booking → alerts with sample data at 390 and 1366 px. Empty and failed queue states, list search and board switching passed. No page overflow at 320, 390, 768, 1024 or 1366 px.
- pnpm run lint:tsnocheck-baseline, pnpm run lint:check (warnings, zero errors), pnpm run type-check, pnpm run build (Vite large-chunk warning) and git diff --check passed locally. Full lint began during the last UI edits. All 17 changed files passed a separate ESLint check with warnings at 13bb3054. Repeat the ordered validation on the eventual integration candidate.
- Pending founder preview approval and GitHub checks. The updated agent.dashboard-showings.smoke.test.ts was not run. Prove actual persistence, competing completions, rescheduling and cross-agent denial on an authorised isolated MySQL target before claiming database verification. D-007 still blocks production. Next proposed increment connects Listings to the same shell and follows a corrected draft through publication, its first enquiry and the next recorded action.

### 2026-12-15 — Listings to first opportunity, local 690ede8a

Branch `feat/agent-first-opportunity-20261214` on `4b2c80c1`. Local source checkpoint only, awaiting founder inspection. No push, PR, CI or deployment for this workspace.

- Keep one agent workspace from Today through Listings, Leads & CRM and Tasks. Separate private authoring IDs from public property IDs. A stale review link never opens an unrelated record. Show rejection feedback in the editor, preserve normal validation and reopen the same submission in private review. Leave photo readiness to the full editor.
- Reuse the agent’s authorised conversation feed for live inventory counts and property-specific CRM links. Distinguish unavailable counts from zero. Hide inventory on loss of access. Limit search to 50 loaded items per status and saved-work suggestions to the 24 recent records returned to Today.
- 98 tests in eight suites passed with `pnpm exec vitest run --config vitest.client.config.ts --no-file-parallelism AgentListings.presentation.test AgentListingInventoryCard.lifecycle.test agentListingActionIds.test AgentListingAccessGate.test AgentDashboardOverview.test ListingWizard.persistence.test listingEditorNavigation.test AgentLeads.test`.
- Chromium on the isolated sample preview at 390 and 1366 px verified review feedback → Pricing → Preview → resubmission, draft continuation, empty and failed states, grid and list, property → matching conversations → callback → Tasks → same conversation, and return to Listings. Also checked inventory width at 320, 768 and 1024 px. No uncaught page or console errors in these runs.
- Ordered checks passed on the unchanged source at 690ede8a. Ran `pnpm run lint:tsnocheck-baseline`, `pnpm run lint:check` (18,234 warnings, zero errors), `pnpm run type-check`, `pnpm run build` (Vite large chunks) and `git diff --check origin/main..HEAD`. The frontend guard uses the same Vite build. No separate alias run. Repeat applicable checks on any changed integration candidate.
- Sample data, mocked API and in-memory updates only. No database operations, real image upload, admin publication, public enquiry delivery, persistent callback, role isolation or live environment verification in this increment. Server, database and full CI suites were not run. Next prove one newly approved public property → enquiry → correct owner → persisted follow-up and viewing after reload, plus denial to another agent, under separate Database Authority approval. D-007 blocks live release.

### 2026-12-15 — General and property enquiries through a viewing, 6c93e028

Edward inspected and accepted the connected workspace at 690ede8a for push and PR review. The interface is unchanged since that inspection. Source on `feat/agent-first-opportunity-20261214` targets `4b2c80c1`. This checkpoint is unmerged. D-007 still blocks production.

- P1 corrected before review. A booking could persist before a failed lead update or missing history. Lock the eligible listing and custodied lead, check the canonical projection, reject closed or mismatched leads and duplicate confirmed appointments for that lead, and commit the viewing, stage and history together. A general profile enquiry keeps its original attribution when the agent chooses a home to view.
- Replaced the schema probe and synthetic lead insert in `agent.dashboard-showings.smoke.test.ts` with a consented public profile enquiry. Verify replay, isolation from a second paid agent, concurrent duplicate booking and stale callback completion. `integration.agent-launch-journey.test.ts` follows an approved listing through the public enquiry router, the property inbox, callback, viewing and expiry, with fresh callers and a stubbed email provider.
- Local evidence on the changed server code includes 85 cases across five focused suites (`SKIP_DB_INIT=1 pnpm exec vitest run --config vitest.server.config.ts --no-file-parallelism agent.inventory-cutover.test agent.lead-gate.test agent.showings-compatibility.test contract.agent-presence-proof.test contract.database-governance-authority.test`). `pnpm db:authority:check` passed 897 static cases and the lifecycle check. The unchanged client retains its earlier evidence. Chromium at 390 and 1366 px additionally verified selecting a home for a general enquiry, a two-client calendar day, reopening the right conversation and preselection for a property enquiry with simulated data.
- Authority scope is consumer verification only. Edward authorised local service recovery on 3307. The governed recovery classified stale metadata, removed only the transient PID/socket/lock files and confirmed the original service fingerprint after start, wait and status. The local disposable target (hash `06bc0ae87b1bc823e97868fc761bfadd88fcba13738e626471f453ee97bdf440`) remained unreachable under the local-owner context. No local provisioning, credential change, migrations, seeds, fixture writes or protected access. Applied head, attempts and readiness unverified. No local apply or release plan used. Expected manifest head 0218.
- Require the normal isolated CI MySQL job for the two integration tests. The local checks prove neither persistence nor external notifications. Verify an authenticated browser reload separately before launch. Next usability opportunity is to focus the selected appointment on busy calendar days.

### 2026-12-15 — Connected workspace merged and verified in CI

[PR #826](https://github.com/Doscoding187/real_estate_portal/pull/826) merged `ba6de9af` as `d46c79d7`, confirmed in subsequent main `7e230665`. [CI Pipeline](https://github.com/Doscoding187/real_estate_portal/actions/runs/49515726789) passed all nine jobs. [Frontend Build Guard](https://github.com/Doscoding187/real_estate_portal/actions/runs/49515726759) passed. The final local lint baseline, lint (18,216 warnings and zero errors), type check, build (large chunks) and whitespace checks passed.

The [isolated MySQL job log](https://github.com/Doscoding187/real_estate_portal/actions/runs/49515726789/job/152445177124) confirms one passing test in each of the two suites described above. General enquiry replay, second-agent isolation, simultaneous booking and stale callback protection passed. The property enquiry survived fresh application callers through callback and viewing. Subscription expiry hid leads while preserving custody. This supersedes the pending CI status above.

No production deployment or live verification. Email was stubbed. Next verify an authenticated browser reload against approved isolated data, including two clients with viewings on the same day. D-007 blocks release.

## 2026-12-15 — Rental and letting parity

Local 060292da on 7e230665 (includes Discovery #827). The December 12 B04 run remains evidence for approved rental publication, public search and detail. The buyer follow-up and later generic profile evidence cannot prove tenant or landlord follow-up.

- AgentSetupWizard, AgentSettings and server/routes/agentOnboarding.ts support rental and mixed focus and specialisations. Agents and agentDiscovery match declared services. Combined filters no longer preselect a buyer or tenant. Explicit buy, sell, rent and let reach consented microsite submissions in mocked tests. Editable enquiry text is insufficient for persistent role reporting. Keep agent_discovery attribution and publicLeadCaptureService recipient authority.
- listing-rent, rental-terms-contract, rentSearchContract, rentPresentation and publicPropertyDto own pricing and terms. AgentListingInventoryCard calls listingRouter.setLifecycle and setListingLifecycleStatus to mark a rental let. Verify both published state and search removal on a governed target.
- agentRouter returns property listingType for pipeline, leads and follow-ups. LeadPipeline now uses the API type, monthly units and rental qualification. Today and Tasks share leadContext. Generic enquiries remain neutral. Existing readiness checks and showing custody remain in force. Offer records a CRM proposal only. No verified screening, formal mandate or lease workflow.
- Local type-check, ts-nocheck baseline, diff check, 216 client tests across 15 suites and 199 server/shared tests across nine suites passed with database initialization disabled for server tests. Changed-file ESLint reported 424 warnings and zero errors. Offline Chromium passed tenant, sale and general contact views at 390 and 1366 px with synthetic records. No API persistence implied.
- Extended e2e/b04/independent-agent-paid-mvp.spec.ts for mixed-agent draft continuation, rental terms, tenant follow-up, booking and Let. Added a rental-only case alongside sale in server/__tests__/integration.agent-launch-journey.test.ts. Both files parsed only. Still require governed execution, paid rental-only browser proof, independent recipient isolation, search removal and direct landlord proof. Current worktree DB unreachable. No previous grant reused. No production access. Founder preview, ordered candidate checks and CI remain pending.

See the Agent Operating System note for assignments and release ordering.

## 2026-12-18 — Ready Assignment 3 · Connected workspace

[PR #828](https://github.com/Doscoding187/real_estate_portal/pull/828) merged configuration only as `25bb0e68` after all four required checks passed. Branch `feat/agent-workspace-20261215` joins that base with the unmodified rental evidence `98e9d839` at `1ca8cfcb`. Local UI checkpoints are `f95c0ecd` (Today), `f9668685` and `3e4b17b6` (integration), `0919b043` and `60b2e000` (regressions). No product push, PR, deployment or founder preview approval. Main advanced separately to `784e1d25`. A local merge simulation found no text conflicts. Revalidate the eventual integration candidate.

Agents can switch between All work, Sales, Rentals and Unknown type across Today, Listings, Leads, Calendar and Tasks. Workspace links carry the selection. Property IDs, monthly rent and sale prices remain distinct. General contacts remain discoverable. This is a transaction view of existing records. Buyer, seller, tenant and landlord reporting still depends on Assignment 2.

### Verification and decision

- Seven focused Vitest files passed 67 cases with `pnpm exec vitest run --no-file-parallelism` (AgentDashboardOverview, ShowingsCalendar, today/workspace, WorkspaceTransaction, AgentLeads, AgentListings.presentation, AgentProductivity). An initial 17 failures were addressed during implementation. `pnpm run lint:tsnocheck-baseline`, `pnpm run type-check` and `git diff --check` passed. Changed-file ESLint had 133 warnings and zero errors. No full product CI or authenticated proof.
- Offline Chromium at 390 and 1366 px passed 80 normal filter/screen combinations across sales, rentals and mixed portfolios, including calendar day detail, general contacts, inventory, amounts and visible counts. Today → CRM → follow-ups retained Rentals. [Local interactive preview](file:///mnt/data/Agent-OS-Connected-Workspace-20261218.html) uses synthetic records and cannot save.
- One independent review found **P1** filtered viewings can appear absent while lookup data is pending, failed or incomplete. **P2** Today examines the latest 50 properties across statuses while Listings fetches active rows first. **P2** a successful cross-transaction booking can be hidden by the retained filter. Additional browser probes reproduced zero viewings during loading and zero active rentals on Today versus one in Listings after 50 newer closures. No P0 or new entitlement bypass identified.
- Hold integration. Seek one founder-approved bounded Sol correction, then targeted Astra recheck. Reconcile live inventory queries, distinguish incomplete lookup from zero, preserve access to unresolved appointments, and reveal the saved booking or explain the filter. Assert the public `rented` status and numeric total in the dashboard test. No post-review corrections yet. Any further substantive findings go to Edward.

### Native delegation evidence

Astra Medium coordinated with four project roles visible. Shell writes restricted to the task workspace and sandbox temporary paths, network off, approval on request, external tools off. Git pointer, control checkout and user config tested non-writable. For CLI 0.177.4 app-server the interactive flags alone did not enforce the pilot. Explicit per-invocation `sandbox_mode=workspace-write`, `approval_policy=on-request`, disabled image generation and disabled web search were also verified before use. Fresh-context delegation avoided an ephemeral history error. No global edits.

Native thread metadata confirmed pl-integrator on gpt-6.2-sol medium, pl-implementer on gpt-6-luna medium for regression tests, and pl-reviewer on gpt-6.3-astra high. Initial Today routing was requested as Luna Medium but its model field was not retained. Interruptions and usage limits split the work across sessions. Final regression worker reported 663,909 input tokens (622,823 cached) and 4,453 output. Reviewer reported 613,407 input (544,759 cached) and 2,602 output. These are per-thread counters, not whole-assignment cost or evidence of savings.

### Rental acceptance dependency

Consumer inspection only on `feat/agent-rental-parity-20261215` at `98e9d839`. Service 3307 available, exact disposable target hash `5e22114720d339d43a78687cd5b74958f4697da24d476b1f5df94a0231fa1be7` unreachable. Read-only `pnpm db:authority:identity:inventory` confirms schema absent, profile unverified, zero orphan grants, legacy shared and unknown grant flags plus server proxy relationships. Review effective access before creation. No restart indicated. Expected manifest head 0218, ledger and attempts unevaluated. Identity plan digest `e5f544fcfd961714ca7c914a806dd9d0a4e2bc202d1a924817df08186ed14a38` is evidence only.

Edward must directly authorize the named target only after access review. Chief of Staff coordination is optional. First allow governed worktree creation (local environment link and ownership profile), reviewed pre-migration per-target roles and private credentials, and migration planning. Separately approve the actual plan and heads before migration, post-migration runtime grants, isolated Place/foundation/scenario preparation and acceptance with controlled mail and two agents. No shared grant change, service recovery, data write, credential change, provisioning or protected operation performed. D-007 still blocks production.

### 18 December 2026 — Assignment 3 correction at `6ca6aacb`

Edward approved one bounded correction and directed a single-engineer workflow for ordinary development. Specialist involvement requires justification and founder approval. Direct runtime `gpt-6-luna` medium, workspace-write, on-request, shell network off, delegation disabled for this invocation. No independent re-review or persistent configuration change. This supersedes the earlier proposed Sol/Astra handoff.

- Today requests the same latest 50 active records as Listings and keeps a separate lookup for appointments. Scoped views retain unclassified appointments with access to all viewings. Today withholds the count during lookup failure or loading and offers retry on failure. Successful bookings open the booked calendar date without the previous transaction filter.
- Focused Vitest coverage passed across the affected cases. Three suites passed initially. The calendar suite reached 9/10 after mock and assertion adjustments, then the remaining booking-success test passed in isolation. No further suite rerun. The two original offline Chromium probes showed one active rental on both screens behind 50 newer closed rows and a pending viewing count during loading. Whitespace checks passed. Prior broad checks apply to the earlier candidate only.
- [Updated offline preview](file:///mnt/data/Agent-OS-Assignment-3-Corrected.html) uses synthetic data. Appointment visibility includes unresolved records, not confirmed transaction attribution. No database access, deployment, push or product PR. Next gate is founder preview. Authenticated persistence and rental acceptance remain separate.


### 18 December 2026 — Assignment 1 resumed on the corrected workspace

The candidate `2682a3c3` builds on `6ca6aacb` and preserves rental checkpoint `98e9d839`. The launch sequence remains paid activation, publication, attributable enquiry, durable follow-up and viewing. The rental branch extends this through marking a property Let and withdrawing it from search. Assignment 2 still owns explicit enquiry intent and role metrics.

- The offline dashboard mounts only Today, Listings, Leads, Calendar and Tasks. Navigation to the Shared Living listing workspace and Services directory reaches the preview boundary. The app separately provides an authenticated Shared Living listing and enquiry workspace with residence-specific mandate review. Its November disposable-target acceptance is historical. The Services provider workspace owns the Requests inbox. Agent referrals carry attribution into Services, while real estate enquiries go to Leads & CRM. A general agent Requests inbox is outside B04.
- Chromium ran the actual candidate frontend at 390 and 1366 px with API connectivity isolated. Shared Living public discovery and the media services category rendered without horizontal overflow. Agent Dashboard, Shared Living listing and provider Requests routes withheld content and showed the session verification error. Authenticated authoring, reply and request delivery remain unverified on this candidate.
- Luna Medium fixed the full Services directory handoff to preserve agent attribution and existing listing, property and Place context. Eight referral/catalog tests passed in two files. The B04 mixed journey now asserts the Let listing disappears after settled rental search at the same canonical Place. The spec passed esbuild syntax parsing. No authorised database-backed run. Repository whitespace checks passed.
- Assignment 1 acceptance still needs paid sales-only and rental-only browser coverage, the mixed B04 journey, fresh sign-in and reload, transaction and appointment continuity, paid-agent lead isolation and lifecycle verification. Prior sales and Shared Living evidence applies to its recorded revisions and targets.

**Historical database inspection.** At that time, MySQL 3307 and disposable workspace targets were unavailable and the manifest head was 0218. Its plan digests were evidence only. Any future work follows current Database Authority rules, including direct operation-specific Edward authorization and exact plan approval. No database or credential changes were made in that workstream.
