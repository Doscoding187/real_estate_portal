# D-008 | First installation and release

This is an attended runbook. Keep ingress closed, workers stopped and sales paused throughout preparation. Stop at a failed gate. A staged directory, a successful build or a matching target hash grants no authority. Edward separately approves spend, provider or credential actions, each protected database operation, deployment, DNS and opening.

## Before ordering

1. Build on a separate clean Linux amd64 machine with Docker Buildx, Engine 28+,
   Compose v2 supporting raw env files, Python 3, Restic, Caddy, Node 22.24.0
   and the repo-pinned pnpm. Run CI including the exact MySQL digest,
   `pnpm db:authority:check`, `ops/vps/test-stack`, `ops/vps/check-backup`,
   `ops/vps/test-roll` and `ops/vps/test-redis` with the pinned Redis binaries.
   Never copy an earlier frontend to a new revision. Review the public build
   inputs including journey flags, maps and sign-in before promotion.

   ```sh
   sha=$(git rev-parse HEAD)
   ops/vps/build-image "$repository:$sha"
   ```

   The build script assembles one image from tracked source and a fresh
   production-mode web build, checks its revision label and runs a network-free
   artifact check. It does not publish. To exercise the exact output, copy
   only /app/dist/public from the built image to a new private temporary folder
   and run `node --import tsx ops/vps/test-shopfront.mts "$folder" "$sha"`.
   This uses real Caddy on loopback, the production storefront middleware and
   simulated API responses. Verify real endpoints separately. After registry
   approval publish privately, record the immutable digest and retain the
   previous paired digest. The plain Docker runtime target lacks the web
   artifact and cannot serve this stack.

   Reviewed linux/amd64 candidates for testing, subject to release approval:

   - Node 22.24.0 bookworm slim pinned in the Dockerfile.
   - MYSQL_IMAGE=mysql@sha256:5f6879400661ce93f2d9080c9855cb8b3e2a65b1a509986abb21e78f44268b00 (8.4.13.1)
   - REDIS_IMAGE=redis@sha256:a99021b1e36a5820dbd79c04eba297494feeb9e7840f340da0cbbcd0f245ba07 (8.2.13)

   Recheck the registry metadata before pull. Keep CI and the deployment
   validator on the same MySQL digest. A passing 8.4.7 run cannot qualify a
   different patch. Until a clean build, migrations, worker admission, load,
   independent full restore and rollback pass, keep the purchase on hold.
2. Approve an exact **new** native installation and grant plan before ordering. The private endpoint is `mysql://mysql:3306/listify_property_sa`, fingerprint `fd14aadf80313c8471952dc64ca68706f9472a042ea5a6b358a22049c5bcf893`. The name is shared by any Compose clone. Independently bind host identity, project, volume identity, certificate chain and release evidence. No existing B08 Azure provisioning command authorizes this target. No ad hoc SQL, automatic startup migrations, CI credentials or restored historical databases.
3. Rehearse the pinned images on a disposable host with two CPUs and the quoted memory. Exercise catalog search, Agent publication and enquiry, both job queues, backup overlap, failed revision and restore. Record peak RSS, host available memory, swap, OOM events, disk latency/growth, response errors, p95 and queue age. Require no OOM/restarts, Redis fallback, delivery loss or sustained swapping. Verify enough space for logs, binlogs, retained images and a separate recovery volume. The service ceilings total 4,908 MiB, leaving at most 1,236 MiB on a 6 GiB guest. Recheck actual usable RAM. Obtain final price, availability, cancellation and backup terms.

## Protected VM3 establishment

This section supersedes the generic first-start order below for VM3. Use the existing Database Authority CLI in a clean registered operator checkout on merged `main` at freshly fetched `origin/main`, with locked dependencies. Keep the app and workers stopped. No development inputs, live credentials in Git, startup SQL or alternate migration runner.

1. Obtain Edward's separate authorization through the Chief of Staff for initial MySQL startup, local secret custody and target inspection. Verify VM3's Ed25519 key independently against `VM3_HOST_KEY`, the pinned image, project `listify`, empty dedicated `listify_mysql_data`, `listify_mysql_socket` and private `listify_data`. Stop on existing or uncertain data. Use the reviewed Compose file and descriptor with private env files, starting **only MySQL** before full app staging. Do not run the combined startup commands below. The backup health check will fail until bootstrap. Record the generated UUID from `auto.cnf` on the mounted data volume and the SHA-256 of the dedicated PEM CA. Verify server SAN `mysql`, chain and image. No root TCP or published port.
2. Set `APP_ENV=production`, `NODE_ENV=production`, `DATABASE_VM3_SERVER_UUID` and `DATABASE_VM3_CA_SHA256`. Mount the public CA read-only at `/run/secrets/mysql_ca`. No process role in the operator. Run `pnpm db:vm3:plan --operation=vm3-bootstrap` offline with no database URL. Review the fingerprint, source revision, UUID/CA binding, account hosts, full grants, manifest, digest and acknowledgement. Compare the binding independently with the approved host, volumes, UUID and CA. A plan grants no permission.
3. Each protected operation needs its own `DATABASE_AUTHORITY_APPROVAL_ACTOR`, `DATABASE_AUTHORITY_APPROVAL_REFERENCE`, `DATABASE_AUTHORITY_APPROVED_FINGERPRINT` (`fd14aadf80313c8471952dc64ca68706f9472a042ea5a6b358a22049c5bcf893`), `DATABASE_AUTHORITY_APPROVED_VM3` (reviewed binding), `DATABASE_AUTHORITY_APPROVED_CREDENTIAL_CLASS` and `DATABASE_CREDENTIAL_CLASS`. Operators also set `DATABASE_AUTHORITY_APPROVED_VM3_OPERATION` to the exact operation. For bootstrap, serving grants and release apply, set `DATABASE_AUTHORITY_APPROVED_VM3_PLAN` to the separately approved phase digest. Do not carry operator approvals into serving processes.
4. With explicit approval for `vm3-bootstrap` and `bootstrap-admin` only, mount the MySQL socket volume at `/var/run/mysqld` and the VM's public host key as `/run/vm3/ssh_host_ed25519_key.pub` in an isolated operator without network access. Supply owner-only private files under `/run/vm3` named `mysql-root`, `read-only`, `migration`, `runtime`, `worker` and `backup-client.cnf`. Use six independently generated 32-byte random values encoded as lowercase hex, kept in approved encrypted custody. The backup file must match the MySQL health-check mount and contain exactly four lines, `[client]`, `user=propertylistify_vm3_backup`, `protocol=socket` and `password=<hex>`. Run `pnpm db:vm3:apply --operation=vm3-bootstrap --ack="$ack"`. This creates the empty schema, inspector, migrator and socket backup account only. Unmount all private files and socket. Confirm health. A failed operation can leave partial DDL. Stop for governed review and never auto-replay.
5. Use only the CA and private network for the release sequence below. Set `DATABASE_URL` to the inspector `propertylistify_vm3_inspector` for `release-plan` with `read-only`. All client URLs use `@mysql:3306/listify_property_sa?sslaccept=strict`. Require 224 pending from `none` to `0223_agent_profile_submission.sql`. Approve the exact release digest and `release-apply` separately with `migration`. Supply `DATABASE_MIGRATION_URL` for `propertylistify_release_migrator` only for that invocation. Recheck the completed ledger as inspector and use `diagnostics` for schema congruency. Require no incomplete attempts, zero pending, all CHECKs enforced and a successful isolated restore. The socket backup uses the rehearsed trigger-free 0223 dump. Re-review that grant and dump before any trigger migration.
6. Repeat steps 2–4 with `vm3-serving-grants` and its own authorization, plan and acknowledgement after schema verification. This establishes `propertylistify_app_runtime` and `propertylistify_job_worker`, with direct grants checked against the reviewed table lists. Neither action starts serving processes. Verify persistence, account denials and backup continuity. Keep the separately approved reference, legal, worker admission, application, DNS and commercial gates below. For later offline staging supply the same UUID, CA hash and approved binding to both role files, with separate role credentials, approval references and approved classes `runtime` and `worker`. Run `check-stack` before any later app start.

## Stage without starting services

Use a patched Ubuntu 24.04 amd64 host with key-only administration, restricted SSH, verified firewall including Docker rules, time sync, security updates, disk/log limits and alerting. Install Docker Engine, Compose v2 with raw env support, Python 3, curl, util-linux, Restic and Caddy. Keep the default web site and public ingress disabled. Only the reverse proxy will accept public HTTP/S. Check Redis host overcommit and AOF rewrite under load. No public MySQL, Redis or Docker API.

Prepare an owner-only private directory outside the checkout. See `test-stack` for the input names only. Never reuse test values. Use separately approved, randomly generated secrets, encrypted custody and private backups of configuration. Do not log resolved Compose config.

- Create `mysql-root`, `mysql-tls/{ca.pem,server.pem,server-key.pem}` with SAN `mysql`, and `backup-client.cnf` with local socket-only backup account in [client]. The API and workers receive only the public CA. Verify the pinned container UIDs can read their respective bind mounts, including the server key and ACL, without exposing them to other host users. Use `redis.acl.template` with PASSWORD_SHA256 replaced by the lowercase SHA-256 hex of the raw Redis password, preserving the leading #. Use the default user with this password, percent-encoded in the URL. Never allow anonymous access. INFO supports client readiness and PEXPIREAT preserves expiry on AOF replay. Verify all serving commands on the pinned server.
- Provide raw `api.env` and `worker.env`. Set exact HTTPS origins APP_URL, FRONTEND_URL, API_URL and CORS_ALLOWED_ORIGINS, TRUST_PROXY for one trusted proxy, JWT and upload signing keys, Redis URL on redis:6379, and role-specific DATABASE_URL on mysql:3306 with `?sslaccept=strict`. Use percent-encoded unique passwords and the actual approved authority actor, reference and fingerprint. Supply separately recorded project, environment and service UUIDs to the worker. No admin, migration, local environment, test selectors or commercial activation keys in serving containers.
- Configure S3 media aliases identically and private proof storage separately in af-south-1. Use separate scoped principals, private proof bucket with public access blocked, encryption, retention, versioning and CORS appropriate to each bucket. Verify upload, read, deletion, denied cross-bucket access and private proof denial to anonymous users. Verify the Resend sender domain, SPF/DKIM, return path, approved recipient inbox, bounce handling and delivery idempotency. Live provider tests require separate permission and can precede a VPS.
- Create a **six-line** descriptor with literal values for PRIVATE_DIR, BUILD_SHA, API_IMAGE, MYSQL_IMAGE, REDIS_IMAGE and SALES_PAUSED=true. Each image must use repository@sha256:<64 hex>. Use a clean administrative shell with no exported Compose or release overrides.

```sh
ops/vps/stage /etc/listify /absolute/private/descriptor
cd /etc/listify
./check-stack
docker compose pull mysql redis api
docker compose up -d mysql redis
```

Verify the image revision before first boot. MySQL stays unhealthy until the approved local backup identity works. Verify empty volume, native server version, exact-case tables, UTC, enforced CHECKs, verified TLS and denied plaintext. Redis must reject anonymous PING and accept authenticated PING. Do not publish database ports to run operator jobs.

## Fresh database sequence

Use the Database Authority playbook from a clean reviewed Git checkout in an ephemeral operator environment joined to `listify_data`. Include the source data packages, CA and named approval variables. Use production APP_ENV and NODE_ENV. No LISTIFY_PROCESS_ROLE. Use the approved inspection identity in DATABASE_URL for plans and verification. Inject a distinct DATABASE_MIGRATION_URL only into approved apply processes. Keep secrets and acknowledgements out of logs and history. Provisioning the empty schema and least-privilege identities requires the approved native bootstrap procedure first. This remains a stop gate until reviewed.

1. Reconcile the manifest, `pnpm db:authority:status` and `pnpm db:authority:context` with the exact approved host, role and target. Run `pnpm db:release:plan --accepted-old-head=none --expected-new-head="$head"` with the accepted full filename. Review every pending file/checksum, head, plan digest, session and lock. Obtain the target acknowledgement via `pnpm db:release:ack`. Only after matching authorization run `pnpm db:release:apply --accepted-old-head=none --expected-new-head="$head" --plan-digest="$digest" --ack="$ack"`. Re-plan with both heads equal. Require zero pending and `pnpm db:schema:congruency` with every CHECK enforced.
2. For each adapter in order, places then commercial, run `pnpm db:release:reference:plan --adapter="$adapter"`. Review national package pins, licensing, held rows and observed state or all foundation prices, terms and entitlements. Obtain a separate approval and `pnpm db:release:reference:ack`. Apply Places with `pnpm db:release:reference:apply --adapter=places --plan-digest="$placeDigest" --ack="$ack"`. Commercial uses `pnpm db:release:reference:apply --adapter=commercial --ack="$ack"` after review of that plan. Run `pnpm db:release:reference:verify --adapter="$adapter"` after each. Require confirmed transaction and connection closure. Never automatically retry uncertain outcomes. No demos, scenario seeds or accounts. Foundation rows alone do not enable sales.
3. Legal owns the reviewed packet, effective window and prior bundle. On a confirmed empty installation prepare with `pnpm db:legal:release:prepare --previous-bundle=none --effective-at="$start" --valid-until="$end"`. Use its JSON packet with `pnpm db:legal:release:plan --packet="$packet"`, separate approval and `pnpm db:legal:release:ack`, then `pnpm db:legal:release:apply --packet="$packet" --plan-digest="$legalDigest" --ack="$ack"` and `pnpm db:legal:release:verify --packet="$packet"`.
4. Verify full effective grants, including read-only ledgers for runtime, restricted Place and legal tables, exact worker table grants, and denied DDL for both. Verify runtime `pnpm db:readiness --purpose=database`. Revoke temporary access through the approved process. Retain redacted evidence. Stop for any divergence.

## Boot, admit and recover

1. In /etc/listify run `docker compose up -d --no-deps api` only after data and dependency checks. Confirm loopback-only publication, `curl -fsS http://127.0.0.1:5000/api/readiness`, correct build SHA, database applicationReady and fingerprint, three healthy Redis modes, S3 configuration and live provider probes. A configured adapter or liveness response alone cannot pass acceptance.
2. In a private administrative session, compare the read-only admission result to the independently approved SHA, target, service IDs, effective grants and queue state. Use an expiry within 30 minutes. Investigate any backlog before enabling dispatch.

   ```sh
   docker compose --profile workers run --no-deps --rm -T email \
     node --import tsx scripts/launchWorkerAdmission.ts --sha "$sha" \
     --fingerprint "$fingerprint" --project-id "$project" --environment-id "$environment" \
     --service-id "$service" --expires-at "$expiry"
   ```

   Admission does not start delivery. After separate approval, install the matched unit files from the staged folder with `install -m 644 listify-*.service listify-*.timer /etc/systemd/system/` and `systemctl daemon-reload`. Run `docker compose --profile workers up -d --no-deps email` and `systemctl enable --now listify-lead.timer`. Check job exit codes, successful delivery and duplicate prevention. Do not also run in-process delivery.
3. Install the reviewed Caddyfile into Caddy's service directory. The apex redirects to HTTPS www with 307, preserving the path and query. The www and API hosts use the same loopback port and Caddy overwrites Host. The external allow-list defaults to loopback only. Set LISTIFY_ALLOWED_CIDRS to approved direct client addresses only in Caddy's private service environment for closed testing. Do not insert a CDN or trust arbitrary forwarded headers. Keep certificate issuance separately controlled. Check both IPv4 and IPv6. Test admission from an allowed and a denied source for apex, www, API and sitemap. Require direct container, database and cache ports to be unreachable. Before switching www check version.json, the Agent entry, a deep link, a prepared Place, sitemap, maintenance 503 and redirect. Plan the Vercel rollback window, domain/DNS custody and paid overlap before any DNS or plan change. Keep the old deployment available until explicit acceptance. Disabling the deployment trigger and retiring billing require separate decisions. Validate before starting. Keep the public route closed until separately authorized for DNS, certificate issuance and hosted testing. Verify proxy trust, origin restrictions, secure cookies, direct port denial, frontend origin and TLS externally. Use the first-customer procedure for a supervised invitation, professional approval before invoice, verified EFT, publication, discovery, enquiry and follow-up. Recheck intake hold and existing customer access before any opening.
4. Provide a root-only /etc/listify/backup.env with BACKUP_DATABASE=listify_property_sa, separate off-host RESTIC_REPOSITORY, RESTIC_PASSWORD_FILE and scoped backup credentials. Verify identity and encryption key recovery before initializing a new repository. No retention deletes during acceptance. Run `systemctl start listify-backup.service`, check the result and enable `systemctl enable --now listify-backup.timer` only after successful verification. The ten-minute timer leaves less than five minutes for transfer and scheduling within a fifteen-minute recovery point. Alert on missed runs and measure age from the consistency point of the newest independently retrievable snapshot. Require continuous off-host logs or a revised design if this misses the target. Never overlap schema changes and logical dumps. Confirm binlog retention, loss tolerance and recovery time with Edward before accepting payment.
5. From a separate recovery environment with authorized repository access, run `restic check --read-data`, select a specific full ID from `restic snapshots --json --tag listify-complete` and run `./restore-stream "$id" /new/private/recovery`. Verify hashes and provenance. Require a separately approved restore to a **different empty isolated target** using a reviewed recovery job. Do not pipe SQL into a serving instance. Check migration ledgers, schema, Place and foundation data, legal pointer, media and private proof references, payments and delivery reconciliation before any cutover. Redis recovery must not replay deliveries or remove billing controls. Keep historical backups untouched.
6. For compatible paired frontend/API revisions, close ingress and pause sales in the durable descriptor and running service first. Stop the lead timer, wait for its job to finish, then drain and stop email. Save the previous approved manifest and retain both images. In /etc/listify run `./roll-api "$candidate_digest" "$sha"` under supervision. The previous image must already carry a matched shopfront. First installation has no rollback anchor, so keep ingress closed until the paired release is independently verified. A stale web version or bad API candidate triggers a return to the previous pinned image. On interruption or a failed rollback keep ingress closed, compare .env with the running image and restore the last compatible pinned revision with sales paused. Verify readiness, re-admit workers, then separately restore traffic. Never automatically downgrade schema or restore over the original volume.
