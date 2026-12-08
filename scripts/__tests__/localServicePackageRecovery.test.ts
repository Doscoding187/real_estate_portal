import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const helper = resolve('scripts/local-db-package-recovery.sh');
const directories: string[] = [];

function shell(body: string, configure = '') {
  const path = mkdtempSync(join(tmpdir(), 'pl-package-recovery-fixture-'));
  directories.push(path);
  const result = spawnSync('bash', ['-c', `
set -euo pipefail
umask 077
SERVICE_USER_HOME="$2"
SERVICE_USER_ID="$(id -u)"
SERVICE_ROOT="$2/service"
DATA_DIR="$SERVICE_ROOT/data"
LOG_FILE="$SERVICE_ROOT/mysqld.log"
SOCKET_PATH="$SERVICE_ROOT/mysql.sock"
PID_FILE="$SERVICE_ROOT/mysqld.pid"
LOCK_FILE="$SERVICE_ROOT/mysql.sock.lock"
IDENTITY_FILE="$SERVICE_ROOT/service.identity"
HOST=127.0.0.1
PORT=3307
mkdir -p "$DATA_DIR" "$2/.config/property-listify/backups"
printf '%s\n' 'fixture data' > "$DATA_DIR/datafile"
printf '%s\n' 'prior evidence' > "$LOG_FILE"
printf '%s\n' 'fixture marker' > "$IDENTITY_FILE"
source "$1"
die() { echo "$*" >&2; exit 1; }
record() { printf '%s\n' "$1" >> "$2" ; }
calls="$SERVICE_USER_HOME/calls"
: > "$calls"
${configure}
${body}
`, 'test', helper, path], { encoding: 'utf8', timeout: 8000 });
  if (result.error) throw result.error;
  return { path, ...result, calls: readFileSync(join(path, 'calls'), 'utf8') };
}

afterEach(() => {
  for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true });
});

const mockedLifecycle = `
package_assert_idle_sockets() { :; }
package_assert_idle_server() { :; }
package_assert_base() { :; }
package_assert_identity() { :; }
package_assert_backup_storage() { :; }
package_plan_material() { echo 'fixture plan'; }
package_assert_stopped() { :; }
read_service_pid() { echo 997002; }
package_shutdown() { record shutdown "$calls"; }
launch_native_mysql() {
  [ "$*" = '/usr/sbin/mysqld --upgrade=NONE' ]
  record start "$calls"
  echo 'ready for connections' >> "$LOG_FILE"
}
wait_for_tcp() { record wait "$calls"; }
package_sql() { echo "$PACKAGE_NEW_VERSION"; }
`;

const run = `
digest=$(printf '%s\n' 'fixture plan' | sha256sum | awk '{print $1}')
package_run 997001 'fixture plan' "$digest"
`;

describe('ENG-001 executable replacement recovery', () => {
  it('checks executable bytes and refuses a different payload', () => {
    const hash = createHash('sha256').update('fixture data\n').digest('hex');
    const result = shell(`
package_require_executable "$DATA_DIR/datafile" "${hash}"
printf '%s\n' altered >> "$DATA_DIR/datafile"
package_require_executable "$DATA_DIR/datafile" "${hash}"
`);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('does not match the verified package payload');
    expect(result.calls).toBe('');
  });

  it.each([
    ['the previous guarded launch', '/usr/sbin/mysqld', '--upgrade=NONE', 0],
    ['the original pre-recovery launcher', 'mysqld', '', 1],
    ['a launch with automatic upgrades', '/usr/sbin/mysqld', '--upgrade=AUTO', 1],
    ['a launch with conflicting port options', '/usr/sbin/mysqld', '--upgrade=NONE --port=3306', 1],
  ])('checks exact arguments for %s', (_reason, executable, options, status) => {
    const result = shell('package_assert_options 23', `
package_hash() {
  [ "$1" = /proc/23/cmdline ]
  printf '%s\\0' '${executable}' --no-defaults --daemonize "--datadir=$DATA_DIR" "--socket=$SOCKET_PATH" \\
    "--pid-file=$PID_FILE" "--log-error=$LOG_FILE" "--bind-address=$HOST" "--port=$PORT" --mysqlx=0 ${options} \\
    | sha256sum | awk '{print $1}'
}
`);
    expect(result.status, result.stderr).toBe(status);
  });

  it('refuses the system port before any lifecycle call', () => {
    const result = shell('PORT=3306; package_assert_base', 'assert_native_mode() { :; }');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('restricted to the native port 3307');
  });

  it.each([
    ['TCP client', 'echo "ESTAB anything"'],
    ['Unix client', 'if [[ "$1" = -Hxap ]]; then echo "u_str ESTAB users:((p,pid=23,fd=5))"; fi'],
    ['unverifiable sockets', 'return 2'],
  ])('refuses %s before approval', (_reason, command) => {
    const result = shell('package_assert_idle_sockets 23', `ss() { ${command}; }`);
    expect(result.status).toBe(1);
    expect(result.calls).toBe('');
  });

  it.each(['client', 'InnoDB transaction', 'event', 'replication', 'prepared XA'] as const)(
    'refuses a non-idle SQL result for %s',
    (reason) => {
      const counts = ['client', 'InnoDB transaction', 'event', 'replication'].map(key =>
        key === reason ? '1' : '0',
      );
      const result = shell('package_assert_idle_server', `
package_sql() {
  if [ "$1" = 'XA RECOVER;' ]; then
    ${reason === 'prepared XA' ? 'echo prepared' : ':'}
  else
    printf '%s\t%s\t%s\t%s/\t%s\t%s\n' "$PACKAGE_OLD_VERSION" "$PORT" "$SOCKET_PATH" "$DATA_DIR" "$HOST" $'${counts.join('\\t')}'
  fi
}
`);
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/transactions|prepared XA/);
    },
  );

  it('refuses a digest mismatch before shutdown', () => {
    const result = shell('package_run 997001 "changed plan" wrong', mockedLifecycle);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('differs from the approved digest');
    expect(result.calls).toBe('');
  });

  it('stops once, verifies a cold archive, starts once with upgrades off, and records evidence', () => {
    const result = shell(run, mockedLifecycle);
    expect(result.status, result.stderr).toBe(0);
    expect(result.calls).toBe('shutdown\nstart\nwait\n');
    expect(result.stdout).toContain('mysql-3307-cold.tar: OK');
    expect(result.stdout).toContain('original data directory, upgrade=NONE');
    const digest = createHash('sha256').update('fixture plan\n').digest('hex');
    const backup = join(result.path, '.config/property-listify/backups', `ENG-001-mysql3307-${digest}`);
    expect(readFileSync(join(backup, 'recovery-state'), 'utf8')).toContain('restart-verified');
    expect(readFileSync(join(backup, 'restart.log'), 'utf8')).toContain('ready for connections');
  });

  it.each([
    ['shutdown failure', 'package_shutdown() { record shutdown "$calls"; return 2; }'],
    ['artifacts remaining', 'package_assert_stopped() { die "runtime artifacts remain"; }'],
    ['backup failure', 'package_backup() { return 2; }'],
    ['changed data directory', 'package_assert_stopped() { mv "$DATA_DIR" "$DATA_DIR-old"; mkdir "$DATA_DIR"; }'],
  ])('never restarts after %s', (_reason, override) => {
    const result = shell(run, `${mockedLifecycle}\n${override}`);
    expect(result.status).not.toBe(0);
    expect(result.calls).toBe('shutdown\n');
  });

  it('does not retry guarded startup', () => {
    const result = shell(run, `${mockedLifecycle}
launch_native_mysql() { record start "$calls"; return 1; }
`);
    expect(result.status).toBe(1);
    expect(result.calls).toBe('shutdown\nstart\n');
    expect(result.stderr).toContain('guarded startup failed');
  });

  it('stops verification if the startup log reports an upgrade', () => {
    const result = shell(run, `${mockedLifecycle}
launch_native_mysql() {
  record start "$calls"
  echo 'upgrading dictionary; ready for connections' >> "$LOG_FILE"
}
`);
    expect(result.status).toBe(1);
    expect(result.calls).toBe('shutdown\nstart\nwait\n');
    expect(result.stderr).toContain('log indicates an upgrade or error');
  });
});
