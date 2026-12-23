# D-008 | First installation and release

This is an attended runbook. Keep ingress closed, workers stopped and sales paused throughout preparation. Stop at a failed gate. A staged directory, a successful build or a matching target hash grants no authority. Edward separately approves spend, provider or credential actions, each protected database operation, deployment, DNS and opening.

## Before ordering

1. Choose the reviewed integrated commit. On a separate build machine run the repository CI gates, `pnpm db:authority:check`, `ops/vps/test-stack`, `ops/vps/check-backup` and `ops/vps/test-roll`. Use Linux, Docker Compose supporting raw env files, Python 3, Restic, Node 22 and the pinned pnpm. Inspect the artifact from a clean checkout with no private files.

   ```sh
   sha=$(git rev-parse HEAD)
   docker build --build-arg BUILD_SHA="$sha" -t "$repository:$sha" .
   docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$repository:$sha"
   ```

   Require the label to equal the reviewed SHA. After registry approval publish privately, capture the immutable digest and retain the previous digest. Pin linux/amd64 native MySQL 8.4 and Redis images by reviewed digest. Build the existing Vercel shopfront separately from the same revision with production VITE_APP_URL, VITE_API_URL and VITE_API_BASE_URL. Verify version and Agent entry page. Keep builds off the small server.
2. Approve an exact **new** native installation and grant plan before ordering. The private endpoint is `mysql://mysql:3306/listify_property_sa`, fingerprint `fd14aadf80313c8471952dc64ca68706f9472a042ea5a6b358a22049c5bcf893`. The name is shared by any Compose clone. Independently bind host identity, project, volume identity, certificate chain and release evidence. No existing B08 Azure provisioning command authorizes this target. No ad hoc SQL, automatic startup migrations, CI credentials or restored historical databases.
3. Rehearse the pinned images on a disposable host with two CPUs and the quoted memory. Exercise catalog search, Agent publication and enquiry, both job queues, backup overlap, failed revision and restore. Record peak RSS, host available memory, swap, OOM events, disk latency/growth, response errors, p95 and queue age. Require no OOM/restarts, Redis fallback, delivery loss or sustained swapping. Verify enough space for logs, binlogs, retained images and a separate recovery volume. The service ceilings total 4,908 MiB, leaving at most 1,236 MiB on a 6 GiB guest. Recheck actual usable RAM. Obtain final price, availability, cancellation and backup terms.

## Stage without starting services

Use a patched Ubuntu 24.04 amd64 host with key-only administration, restricted SSH, verified firewall including Docker rules, time sync, security updates, disk/log limits and alerting. Install Docker Engine, Compose v2 with raw env support, Python 3, curl, util-linux, Restic and Caddy. Keep the default web site and public ingress disabled. Only the reverse proxy will accept public HTTP/S. Check Redis host overcommit and AOF rewrite under load. No public MySQL, Redis or Docker API.

Prepare an owner-only private directory outside the checkout. See `test-stack` for the input names only. Never reuse test values. Use separately approved, randomly generated secrets, encrypted custody and private backups of configuration. Do not log resolved Compose config.

- Create `mysql-root`, `mysql-tls/{ca.pem,server.pem,server-key.pem}` with SAN `mysql`, and `backup-client.cnf` with local socket-only backup account in [client]. The API and workers receive only the public CA. Verify the pinned container UIDs can read their respective bind mounts, including the server key and ACL, without exposing them to other host users. Use `redis.acl` with password hash, required app commands and no unauthenticated access.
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
3. Install the reviewed Caddyfile into Caddy's service directory and supply API_HOST through its service environment. Validate before starting. Keep the public route closed until separately authorized for DNS, certificate issuance and hosted testing. Verify proxy trust, origin restrictions, secure cookies, direct port denial, frontend origin and TLS externally. Use the first-customer procedure for a supervised invitation, professional approval before invoice, verified EFT, publication, discovery, enquiry and follow-up. Recheck intake hold and existing customer access before any opening.
4. Provide a root-only /etc/listify/backup.env with BACKUP_DATABASE=listify_property_sa, separate off-host RESTIC_REPOSITORY, RESTIC_PASSWORD_FILE and scoped backup credentials. Verify identity and encryption key recovery before initializing a new repository. No retention deletes during acceptance. Run `systemctl start listify-backup.service`, check the result and enable `systemctl enable --now listify-backup.timer` only after successful verification. Alert on failure or a missed 15-minute interval. Confirm binlog retention, loss tolerance and recovery time with Edward before accepting payment.
5. From a separate recovery environment with authorized repository access, run `restic check --read-data`, select a specific full ID from `restic snapshots --json --tag listify-complete` and run `./restore-stream "$id" /new/private/recovery`. Verify hashes and provenance. Require a separately approved restore to a **different empty isolated target** using a reviewed recovery job. Do not pipe SQL into a serving instance. Check migration ledgers, schema, Place and foundation data, legal pointer, media and private proof references, payments and delivery reconciliation before any cutover. Redis recovery must not replay deliveries or remove billing controls. Keep historical backups untouched.
6. For compatible app-only revisions, close ingress and pause sales in the durable descriptor and running service first. Stop the lead timer, wait for its job to finish, then drain and stop email. Save the previous approved manifest and retain both images. In /etc/listify run `./roll-api "$candidate_digest" "$sha"` under supervision. A bad candidate triggers a return to the previous pinned image. On interruption or a failed rollback keep ingress closed, compare .env with the running image and restore the last compatible pinned revision with sales paused. Verify readiness, re-admit workers, then separately restore traffic. Never automatically downgrade schema or restore over the original volume.
