# ENG-001 operator path, sourced only by local-db.sh's explicit recovery commands.
# These executable hashes were independently matched to Ubuntu-signed amd64
# noble-security snapshot packages. A caller cannot supply alternative hashes.
readonly PACKAGE_OLD_VERSION=8.0.46-0ubuntu0.24.04.3
readonly PACKAGE_NEW_VERSION=8.0.46-0ubuntu0.24.04.5
readonly PACKAGE_OLD_EXE=87a1e35efb6219d7c22df47f78d02d4d14277f981ec54ad251f51c2df88350f0
readonly PACKAGE_NEW_EXE=55c8aae4bbe37a9a4e30b6a042e5ad2cf27cf79e085d12229c11dab14d79ced9
readonly PACKAGE_MYSQLD=/usr/sbin/mysqld
readonly PACKAGE_BACKUP_ROOT="$SERVICE_USER_HOME/.config/property-listify/backups"
readonly PACKAGE_CURRENT_DB=listify_wt_real_estate_portal_04ac8b11214e
readonly PACKAGE_HISTORICAL_DB=listify_wt_real_estate_portal_a13744db62fb

package_hash() {
  sha256sum -- "$1" | awk '{print $1}'
}

package_require_executable() {
  local actual
  actual="$(package_hash "$1")" || die "could not hash the MySQL executable"
  [ "$actual" = "$2" ] || die "MySQL executable does not match the verified package payload"
}

package_assert_base() {
  assert_native_mode
  [ "$HOST:$PORT" = 127.0.0.1:3307 ] || die "package recovery is restricted to the native port 3307 service"
  [ -d "$SERVICE_UID_ROOT" ] && [ -d "$SERVICE_ROOT" ] || die "existing native service root is required"
  ensure_service_root
  assert_data_state
  assert_runtime_artifact_shapes
  [ -d "$DATA_DIR/mysql" ] || die "an existing initialized data directory is required"
  [ -f "$LOG_FILE" ] && [ "$(stat -c %u "$LOG_FILE")" = "$SERVICE_USER_ID" ] ||
    die "an owned service log is required"
  [ -f "$PACKAGE_MYSQLD" ] && [ ! -L "$PACKAGE_MYSQLD" ] &&
    [ "$(stat -c %u "$PACKAGE_MYSQLD")" = 0 ] || die "installed MySQL executable is not the package path"
  package_require_executable "$PACKAGE_MYSQLD" "$PACKAGE_NEW_EXE"
}

package_assert_options() {
  local pid="$1" installed_path="$2" mode="$3" expected actual
  # Require the complete launcher argv. Extra options could select another
  # socket, data directory, host or port, even if the expected ones appear too.
  local -a args=(--no-defaults --daemonize "--datadir=$DATA_DIR" "--socket=$SOCKET_PATH"
    "--pid-file=$PID_FILE" "--log-error=$LOG_FILE" "--bind-address=$HOST" "--port=$PORT" --mysqlx=0)
  if [ "$mode" = new ]; then args+=(--upgrade=NONE); fi
  if [ "$mode" = old ]; then installed_path=mysqld; fi
  actual="$(package_hash "/proc/$pid/cmdline")" || die "cannot read process arguments"
  expected="$(printf '%s\0' "$installed_path" "${args[@]}" | sha256sum | awk '{print $1}')"
  [ "$actual" = "$expected" ] || die "MySQL process arguments do not match the exact native launcher"
}

package_assert_listeners() {
  local pid="$1" tcp unix
  tcp="$(ss -Hltpn "sport = :$PORT")" || die "cannot inspect TCP listeners"
  unix="$(ss -Hxlpn | awk -v socket="$SOCKET_PATH" '$5 == socket')" ||
    die "cannot inspect Unix listeners"
  [ "$(awk -v addr="$HOST:$PORT" -v proc="pid=$pid," '$4 == addr && index($0,proc) {print NR}' <<<"$tcp")" = 1 ] &&
    [[ "$tcp" != *$'\n'* ]] || die "TCP listener is not exactly the expected loopback process"
  [[ "$unix" == *"pid=$pid,"* && "$unix" != *$'\n'* ]] ||
    die "Unix listener is not exactly the expected process"
}

package_assert_identity() {
  local pid="$1" mode="$2" expected_exe="$PACKAGE_MYSQLD" expected_hash="$PACKAGE_NEW_EXE"
  [ "$(read_service_pid)" = "$pid" ] || die "service PID has changed"
  [ -d "/proc/$pid" ] && [ "$(stat -c %u "/proc/$pid")" = "$SERVICE_USER_ID" ] ||
    die "service process owner differs"
  if [ "$mode" = old ]; then
    expected_exe+=' (deleted)'
    expected_hash="$PACKAGE_OLD_EXE"
    [ "$(stat -Lc '%d:%i' "/proc/$pid/exe")" != "$(stat -Lc '%d:%i' "$PACKAGE_MYSQLD")" ] ||
      die "package replacement requires distinct executable inodes"
  fi
  [ "$(readlink "/proc/$pid/exe")" = "$expected_exe" ] || die "unexpected executable link"
  package_require_executable "/proc/$pid/exe" "$expected_hash"
  [ "$(readlink "/proc/$pid/cwd")" = "$DATA_DIR" ] || die "process data directory differs"
  package_assert_options "$pid" "$PACKAGE_MYSQLD" "$mode"
  assert_socket_lock_artifacts "$pid"
  package_assert_listeners "$pid"
}

package_assert_idle_sockets() {
  local pid="$1" tcp unix
  tcp="$(ss -Htn state established "( sport = :$PORT or dport = :$PORT )")" ||
    die "cannot inspect TCP sessions"
  unix="$(ss -Hxap | awk -v proc="pid=$pid," '$2 != "LISTEN" && index($0,proc)')" ||
    die "cannot inspect Unix sessions"
  [ -z "$tcp" ] && [ -z "$unix" ] || die "connected MySQL clients were found"
}

package_sql() {
  # Explicit flags plus an empty environment prevent client defaults from
  # selecting another user, socket, TCP port or password.
  timeout 15s env -i HOME=/nonexistent MYSQL_TEST_LOGIN_FILE=/dev/null PATH=/usr/bin:/usr/sbin \
    /usr/bin/mysql --no-defaults --protocol=socket --socket="$SOCKET_PATH" \
    --user=root --skip-password --connect-timeout=5 --batch --skip-column-names --execute="$1"
}

package_assert_idle_server() {
  local result xa
  result="$(package_sql 'SELECT VERSION(), @@port, @@socket, @@datadir, @@bind_address,
    (SELECT COUNT(*) FROM performance_schema.threads WHERE TYPE = "FOREGROUND" AND PROCESSLIST_ID IS NOT NULL AND PROCESSLIST_ID <> CONNECTION_ID()
      AND (PROCESSLIST_COMMAND IS NULL OR PROCESSLIST_COMMAND <> "Daemon"
        OR NAME NOT IN ("thread/sql/compress_gtid_table", "thread/sql/event_scheduler"))),
    (SELECT COUNT(*) FROM information_schema.innodb_trx),
    (SELECT COUNT(*) FROM information_schema.events WHERE STATUS = "ENABLED"),
    (SELECT COUNT(*) FROM performance_schema.replication_connection_status);')" ||
    die "cannot verify live server identity and transaction state"
  [ "$result" = "$(printf '%s\t%s\t%s\t%s/\t%s\t0\t0\t0\t0' "$PACKAGE_OLD_VERSION" "$PORT" "$SOCKET_PATH" "$DATA_DIR" "$HOST")" ] ||
    die "unexpected server identity, clients, transactions, enabled events or replication"
  xa="$(package_sql 'XA RECOVER;')" || die "cannot verify prepared XA transactions"
  [ -z "$xa" ] || die "prepared XA transactions were found"
}

package_assert_backup_storage() {
  local used apparent available special mounts
  assert_owned_directory "$PACKAGE_BACKUP_ROOT"
  [ "$(realpath -e "$PACKAGE_BACKUP_ROOT")" = "$PACKAGE_BACKUP_ROOT" ] ||
    die "backup directory must not traverse a symlink"
  [ "$(findmnt -n -o FSTYPE -T "$PACKAGE_BACKUP_ROOT")" = ext4 ] ||
    die "cold backup requires native EXT4 storage"
  mounts="$(findmnt -rn -o TARGET | awk -v data="$DATA_DIR" '$0 == data || index($0,data "/") == 1')" ||
    die "cannot inspect data mounts"
  special="$(find "$DATA_DIR" -xdev ! -type f ! -type d -print -quit)" ||
    die "cannot inspect data directory entries"
  [ -z "$mounts" ] && [ -z "$special" ] || die "data directory contains an unexpected mount or special file"
  used="$(du -sB1 -- "$DATA_DIR" "$LOG_FILE" | awk '{ sum += $1 } END { print sum }')" ||
    die "cannot measure backup allocation"
  apparent="$(du -sb -- "$DATA_DIR" "$LOG_FILE" | awk '{ sum += $1 } END { print sum }')" ||
    die "cannot measure apparent backup size"
  available="$(df -B1 --output=avail -- "$PACKAGE_BACKUP_ROOT" | tail -1)" ||
    die "cannot measure free backup space"
  [ "$used" -gt 0 ] && [ "$apparent" -gt 0 ] &&
    [ "$available" -gt "$(( (used > apparent ? used : apparent) + 21 * 1024**3 ))" ] ||
    die "insufficient EXT4 capacity for the cold backup and reserve"
}

package_plan_material() {
  local pid="$1" start_ticks started_at installed_at
  start_ticks="$(awk '{print $22}' "/proc/$pid/stat")"
  started_at="$(LC_ALL=C ps -p "$pid" -o lstart=)"
  installed_at="$(stat -c %Z "$PACKAGE_MYSQLD")"
  [[ "$start_ticks" =~ ^[0-9]+$ && "$installed_at" =~ ^[0-9]+$ ]] &&
    [ "$(LC_ALL=C date -d "$started_at" +%s)" -lt "$installed_at" ] ||
    die "process did not precede the installed executable replacement"
  printf '%s\n' ENG-001 "$(cat /proc/sys/kernel/random/boot_id)" "$pid" "$start_ticks" "$SERVICE_USER_ID" \
    "$HOST:$PORT" "$SOCKET_PATH" "$DATA_DIR" "$PACKAGE_BACKUP_ROOT" "$(service_fingerprint)" \
    "$(stat -Lc '%d:%i' "/proc/$pid/exe")" "$(stat -Lc '%d:%i' "$PACKAGE_MYSQLD")" \
    "$(stat -c '%d:%i' "$DATA_DIR")" "$(stat -c '%d:%i' "$SOCKET_PATH")" \
    "$PACKAGE_OLD_EXE" "$PACKAGE_NEW_EXE" \
    "$(package_hash "${BASH_SOURCE[0]}")" "$(package_hash "$(dirname "${BASH_SOURCE[0]}")/local-db.sh")"
}

package_assert_stopped() {
  local pid="$1" artifact listeners tcp
  [ ! -d "/proc/$pid" ] || die "original MySQL process has not exited"
  tcp="$(ss -Hltpn "sport = :$PORT")" || die "cannot inspect stopped TCP listener"
  [ -z "$tcp" ] || die "TCP listener remains after shutdown"
  for artifact in "$PID_FILE" "$SOCKET_PATH" "$LOCK_FILE"; do
    [ ! -e "$artifact" ] && [ ! -L "$artifact" ] || die "runtime artifact remains after shutdown: $artifact"
  done
  listeners="$(ss -Hxlpn | awk -v socket="$SOCKET_PATH" '$5 == socket')" ||
    die "cannot inspect stopped Unix socket"
  [ -z "$listeners" ] || die "Unix listener remains after shutdown"
  assert_known_process_or_stopped
}

package_backup() {
  local backup="$1"
  tar --sparse --acls --xattrs --numeric-owner --one-file-system \
    -C "$SERVICE_ROOT" -cf "$backup/mysql-3307-cold.tar" data service.identity mysqld.log
  tar --compare --acls --xattrs -C "$SERVICE_ROOT" -f "$backup/mysql-3307-cold.tar"
  (cd "$backup" && sha256sum mysql-3307-cold.tar > SHA256SUMS && sha256sum --check SHA256SUMS)
  sync -f "$backup"
}

package_shutdown() {
  env -i HOME=/nonexistent MYSQL_TEST_LOGIN_FILE=/dev/null PATH=/usr/bin:/usr/sbin \
    /usr/bin/mysqladmin --no-defaults --protocol=socket --socket="$SOCKET_PATH" \
    --user=root --skip-password --connect-timeout=5 --shutdown-timeout=30 shutdown
}

package_run() {
  local pid="$1" plan="$2" approved_digest="$3" digest backup bytes old_data installed_inode new_pid log_inode log_bytes fresh_log backup_fd
  digest="$(printf '%s\n' "$plan" | sha256sum | awk '{print $1}')"
  [ "$digest" = "$approved_digest" ] || die "fresh recovery plan differs from the approved digest"
  exec {backup_fd}<"$PACKAGE_BACKUP_ROOT"
  flock -n "$backup_fd" || die "another recovery is in progress"
  backup="$PACKAGE_BACKUP_ROOT/ENG-001-mysql3307-$digest"
  mkdir -m 700 -- "$backup" || die "recovery record already exists or could not be created"
  printf '%s\n' "$plan" > "$backup/recovery-plan"
  printf 'Recovery record: %s\n' "$backup"
  old_data="$(stat -c '%d:%i' "$DATA_DIR")"
  installed_inode="$(stat -Lc '%d:%i' "$PACKAGE_MYSQLD")"
  package_assert_idle_sockets "$pid"
  package_assert_idle_server
  package_assert_base
  package_assert_identity "$pid" old
  [ "$(package_plan_material "$pid")" = "$plan" ] || die "service identity changed before shutdown"
  package_assert_idle_sockets "$pid"
  printf '%s shutdown-requested\n' "$(date -Is)" >> "$backup/recovery-state"
  sync -f "$backup"
  package_assert_idle_sockets "$pid"
  package_shutdown || die "graceful Unix socket shutdown failed"
  for _ in $(seq 1 30); do
    [ -d "/proc/$pid" ] || break
    sleep 1
  done
  package_assert_stopped "$pid"
  printf '%s shutdown-verified\n' "$(date -Is)" >> "$backup/recovery-state"
  echo "Shutdown verified for PID $pid"
  package_assert_base
  [ "$(stat -c '%d:%i' "$DATA_DIR")" = "$old_data" ] || die "data directory changed after shutdown"
  package_assert_backup_storage
  package_backup "$backup"
  bytes="$(stat -c %s "$backup/mysql-3307-cold.tar")"
  printf '%s backup-verified bytes=%s\n' "$(date -Is)" "$bytes" >> "$backup/recovery-state"
  echo "Cold backup verified: $bytes bytes"

  package_assert_stopped "$pid"
  package_assert_base
  [ "$(stat -c '%d:%i' "$DATA_DIR")" = "$old_data" ] &&
    [ "$(stat -Lc '%d:%i' "$PACKAGE_MYSQLD")" = "$installed_inode" ] ||
    die "data directory or installed executable changed before restart"
  log_inode="$(stat -c '%d:%i' "$LOG_FILE")"
  log_bytes="$(stat -c %s "$LOG_FILE")"
  printf '%s restart-requested upgrade=NONE\n' "$(date -Is)" >> "$backup/recovery-state"
  launch_native_mysql "$PACKAGE_MYSQLD" --upgrade=NONE ||
    die "guarded startup failed; preserve data, backup and logs"
  wait_for_tcp
  new_pid="$(read_service_pid)"
  package_assert_identity "$new_pid" new
  [ "$(stat -c '%d:%i' "$DATA_DIR")" = "$old_data" ] &&
    [ "$(stat -c '%d:%i' "$LOG_FILE")" = "$log_inode" ] ||
    die "service data directory or log changed"
  [ "$(package_sql 'SELECT VERSION();')" = "$PACKAGE_NEW_VERSION" ] || die "unexpected restarted MySQL version"
  fresh_log="$(tail -c "+$((log_bytes + 1))" -- "$LOG_FILE")"
  printf '%s\n' "$fresh_log" > "$backup/restart.log"
  [[ "$fresh_log" == *"ready for connections"* ]] || die "new service log lacks readiness"
  if grep -Eiq 'upgrad|\[ERROR\]' <<<"$fresh_log"; then
    die "new service log indicates an upgrade or error; review before continuing"
  fi
  printf '%s restart-verified pid=%s upgrade=NONE\n' "$(date -Is)" "$new_pid" >> "$backup/recovery-state"
  sync -f "$backup"
  echo "Recovery verified: PID $new_pid MySQL $PACKAGE_NEW_VERSION, original data directory, upgrade=NONE"
}

# Match role-account versions using the fixed target-bound v1 role prefix.
package_role_keys() {
  local db="$1" owner role prefix digest
  case "$db" in
    "$PACKAGE_CURRENT_DB") owner=04ac8b11214e2faab1e9a2c1 ;;
    "$PACKAGE_HISTORICAL_DB") owner=a13744db62fb6b43ef95624a ;;
    *) die "unknown inventory identity" ;;
  esac
  for role in runtime migration read-only; do
    case "$role" in
      runtime) prefix=plrt_ ;;
      migration) prefix=plmg_ ;;
      read-only) prefix=plro_ ;;
    esac
    digest="$(printf '%s\0%s\0%s\0%s' property-listify-local-db-role:v1 "$owner" "mysql://$HOST:$PORT/$db" "$role" | sha256sum)"
    printf '%s%s_v
' "$prefix" "${digest:0:20}"
  done
}

package_inventory() {
  local pid="$1" db schema ledger attempts role_pattern
  package_assert_identity "$pid" new
  # Fixed, named targets. No arbitrary SQL, schema name or provider is accepted.
  for db in "$PACKAGE_CURRENT_DB" "$PACKAGE_HISTORICAL_DB"; do
    schema="$(package_sql "SELECT COUNT(*) FROM information_schema.schemata WHERE SCHEMA_NAME = '$db';")"
    [[ "$schema" =~ ^[01]$ ]] || die "ambiguous schema inventory"
    printf 'Target %s exists=%s\n' "$db" "$schema"
    role_pattern="$(package_role_keys "$db" | paste -sd '|')"
    package_sql "SELECT 'role-account-count', COUNT(*) FROM mysql.user
      WHERE REGEXP_LIKE(User, '^($role_pattern)[0-9]{3}$', 'c');"
    package_sql "SELECT 'grant-count', source_table, COUNT(*), COUNT(DISTINCT User, Host) FROM (
      SELECT 'schema' AS source_table, Db, User, Host FROM mysql.db
      UNION ALL SELECT 'table', Db, User, Host FROM mysql.tables_priv
      UNION ALL SELECT 'column', Db, User, Host FROM mysql.columns_priv
      UNION ALL SELECT 'routine', Db, User, Host FROM mysql.procs_priv
      ) AS grants_by_target
      WHERE (source_table = 'schema' AND '$db' LIKE Db)
        OR (source_table <> 'schema' AND Db = '$db')
      GROUP BY source_table ORDER BY source_table;"
    if [ "$schema" = 0 ]; then continue; fi
    package_sql "SELECT 'objects', TABLE_TYPE, COUNT(*) FROM information_schema.tables
      WHERE TABLE_SCHEMA = '$db' GROUP BY TABLE_TYPE ORDER BY TABLE_TYPE;"
    ledger="$(package_sql "SELECT COUNT(*) FROM information_schema.tables
      WHERE TABLE_SCHEMA = '$db' AND TABLE_NAME = 'sql_migration_history' AND TABLE_TYPE = 'BASE TABLE';")"
    attempts="$(package_sql "SELECT COUNT(*) FROM information_schema.tables
      WHERE TABLE_SCHEMA = '$db' AND TABLE_NAME = 'sql_migration_attempts' AND TABLE_TYPE = 'BASE TABLE';")"
    printf 'Migration ledger present=%s attempt ledger present=%s\n' "$ledger" "$attempts"
    if [ "$ledger" = 1 ]; then
      package_sql "SELECT 'ledger-count', COUNT(*) FROM \`$db\`.sql_migration_history;
        SELECT 'ledger-head', filename, checksum FROM \`$db\`.sql_migration_history ORDER BY numeric_version DESC LIMIT 1;"
    fi
    if [ "$attempts" = 1 ]; then
      package_sql "SELECT 'attempt-state', state, COUNT(*) FROM \`$db\`.sql_migration_attempts GROUP BY state;"
    fi
  done
}

package_recovery() {
  local action="$1" pid plan digest
  shift
  case "$action:$#" in
    package-recovery-plan:0|package-recovery-inventory:0) ;;
    package-recovery-run:1)
      [[ "$1" =~ ^--plan-digest=[a-f0-9]{64}$ ]] || die "an exact reviewed plan digest is required"
      ;;
    *) die "invalid package recovery action or arguments" ;;
  esac
  package_assert_base
  pid="$(read_service_pid)" || die "native service PID is missing"
  if [ "$action" = package-recovery-inventory ]; then package_inventory "$pid"; return; fi
  package_assert_identity "$pid" old
  package_assert_idle_sockets "$pid"
  package_assert_backup_storage
  plan="$(package_plan_material "$pid")"
  digest="$(printf '%s\n' "$plan" | sha256sum | awk '{print $1}')"
  if [ "$action" = package-recovery-plan ]; then
    package_assert_idle_server
    package_assert_idle_sockets "$pid"
    printf 'Plan digest: %s\n%s\n' "$digest" "$plan"
  else
    package_run "$pid" "$plan" "${1#--plan-digest=}"
  fi
}
