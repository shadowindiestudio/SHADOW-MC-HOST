import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function readJson<T = Record<string, unknown>>(relPath: string): T {
  return JSON.parse(readText(relPath)) as T;
}

test('manifest version parity across package.json, tauri.conf.json, and Cargo.toml', () => {
  const pkg = readJson<{ version: string; devDependencies?: Record<string, string> }>('package.json');
  const tauri = readJson<{
    productName: string;
    version: string;
    identifier: string;
  }>('src-tauri/tauri.conf.json');
  const cargo = readText('src-tauri/Cargo.toml');
  const cargoVersionMatch = cargo.match(/^version\s*=\s*"([^"]+)"/m);

  assert.ok(cargoVersionMatch, 'Cargo.toml must declare [package].version');
  assert.equal(pkg.version, tauri.version);
  assert.equal(pkg.version, cargoVersionMatch[1]);
  assert.equal(tauri.productName, 'SHADOW MC HOST');
  assert.equal(tauri.identifier, 'com.shadowmchost.desktop');
  assert.ok(pkg.devDependencies?.tsx, 'tsx must remain a local devDependency');
});

test('Tauri v2 Windows installer config stays minimal, per-user, and unsigned-honest', () => {
  const tauri = readJson<{
    app: { security: { csp: string } };
    bundle: {
      active: boolean;
      targets: string[];
      icon: string[];
      windows: {
        certificateThumbprint: string | null;
        digestAlgorithm: string | null;
        webviewInstallMode: { type: string; silent?: boolean };
        nsis: {
          installMode: string;
          startMenuFolder: string;
          compression: string;
        };
      };
    };
  }>('src-tauri/tauri.conf.json');

  assert.equal(tauri.bundle.active, true);
  assert.deepEqual(tauri.bundle.targets, ['nsis']);
  assert.equal(tauri.bundle.windows.certificateThumbprint, null);
  assert.equal(tauri.bundle.windows.digestAlgorithm, 'sha256');
  assert.deepEqual(tauri.bundle.windows.webviewInstallMode, {
    type: 'downloadBootstrapper',
    silent: false,
  });
  assert.equal(tauri.bundle.windows.nsis.installMode, 'currentUser');
  assert.equal(tauri.bundle.windows.nsis.startMenuFolder, 'SHADOW MC HOST');
  assert.equal(tauri.bundle.windows.nsis.compression, 'lzma');
  assert.ok(tauri.app.security.csp.includes("default-src 'self'"));

  for (const iconRel of tauri.bundle.icon) {
    const iconPath = path.join(ROOT, 'src-tauri', iconRel);
    assert.ok(fs.existsSync(iconPath), `Declared icon missing: ${iconRel}`);
    assert.ok(fs.statSync(iconPath).size > 0, `Declared icon empty: ${iconRel}`);
  }
});

test('Tauri capabilities stay strictly minimal', () => {
  const cap = readJson<{
    identifier: string;
    windows: string[];
    permissions: string[];
  }>('src-tauri/capabilities/default.json');

  assert.equal(cap.identifier, 'default');
  assert.deepEqual(cap.windows, ['main']);
  assert.deepEqual(cap.permissions, ['core:default']);
});

test('GitHub release workflow enforces exit codes, allowlist, ZIP inspection, LF checksums, and safe ref handling', () => {
  const wf = readText('.github/workflows/windows-release.yml');

  // S171-001: Every cargo pipeline piped to Tee-Object must explicitly check $LASTEXITCODE
  const cargoTeeMatches = wf.match(/cargo (fmt|check|clippy|test)[^\n]*Tee-Object[^\n]*\n[^\n]*/g) ?? [];
  assert.equal(cargoTeeMatches.length, 4, 'Expected 4 cargo ... | Tee-Object validation steps');
  for (const block of cargoTeeMatches) {
    assert.match(block, /if \(\$LASTEXITCODE -ne 0\)/, `Missing $LASTEXITCODE guard: ${block}`);
  }

  // S171-002: Strict allowlist + ZIP entry check + LF checksums + draft-release verification
  assert.match(wf, /expectedExePattern/);
  assert.match(wf, /ZipFile\]::OpenRead/);
  assert.match(wf, /PORTABLE_BUILD_GUIDE\.md/);
  assert.match(wf, /WINDOWS_INSTALL_GUIDE\.md/);
  assert.match(wf, /shadow-mc-host\.exe/);
  assert.match(wf, /WriteAllText\(\$outFile,\s*\$content,\s*\[System\.Text\.Encoding\]::ASCII\)/);
  assert.match(wf, /sha256sum -c SHA256SUMS\.txt/);
  assert.doesNotMatch(wf, /if \(Test-Path \$doc\)/, 'Missing docs must fail loudly instead of silently skipping');

  // S171-003: Never interpolate github.ref_type / github.ref_name directly into run script
  assert.doesNotMatch(wf, /"\$\{\{\s*github\.ref_(type|name)\s*\}\}"/);
  assert.match(wf, /GITHUB_REF_TYPE:\s*\$\{\{\s*github\.ref_type\s*\}\}/);
  assert.match(wf, /GITHUB_REF_NAME:\s*\$\{\{\s*github\.ref_name\s*\}\}/);
  assert.match(wf, /\$env:GITHUB_REF_TYPE/);
  assert.match(wf, /\$env:GITHUB_REF_NAME/);

  // S171-005: Use lockfile-pinned tsx
  assert.match(wf, /npx --no-install tsx --test src\/lib\/\*\.test\.ts src\/components\/\*\.test\.tsx/);
  assert.doesNotMatch(wf, /npx --yes tsx/);

  // Safety invariants
  assert.match(wf, /draft:\s*true/);
  assert.match(wf, /prerelease:\s*true/);
  assert.doesNotMatch(wf, /continue-on-error:\s*true/);
  assert.doesNotMatch(wf, /secrets\.(PFX|CSC_|CERT|SIGN)/i);
});

test('gitignore excludes release outputs, certificates, keys, and local env files', () => {
  const gitignore = readText('.gitignore');
  for (const required of ['release-artifacts/', '*.pfx', '*.p12', '*.key', '*.pem', '*.cer', '*.crt', '.env*', '!.env.example']) {
    assert.ok(gitignore.split(/\r?\n/).includes(required), `Missing .gitignore rule: ${required}`);
  }
});

test('docs use lockfile-pinned tsx and retain honest draft/portable/signing warnings', () => {
  const buildGuide = readText('docs/RELEASE_BUILD_GUIDE.md');
  const processGuide = readText('docs/RELEASE_PROCESS_GUIDE.md');
  const notesTemplate = readText('docs/RELEASE_NOTES_TEMPLATE.md');

  assert.doesNotMatch(buildGuide, /npx --yes tsx/);
  assert.doesNotMatch(processGuide, /npx --yes tsx/);
  assert.match(buildGuide, /npx --no-install tsx --test/);
  assert.match(processGuide, /npx --no-install tsx --test/);
  assert.match(notesTemplate, /DRAFT TEMPLATE/);
  assert.match(notesTemplate, /UNSIGNED/);
});

test('Part 18.1: bidirectional 1:1 Tauri command parity between Rust generate_handler and tauriBridge.ts', () => {
  const libRs = readText('src-tauri/src/lib.rs');
  const bridgeTs = readText('src/lib/tauriBridge.ts');
  const handlerMatch = libRs.match(/generate_handler!\[([\s\S]*?)\]/);
  assert.ok(handlerMatch, 'Could not locate tauri::generate_handler! in src-tauri/src/lib.rs');

  const rustCommands = new Set(
    [...handlerMatch[1].matchAll(/commands::([a-z0-9_]+)/g)].map((m) => m[1]),
  );
  const tsCommands = new Set(
    [
      ...bridgeTs.matchAll(
        /\binvoke[A-Za-z0-9_]*\s*(?:<[^>]*>)?\s*\(\s*['"]([a-z0-9_]+)['"]/g,
      ),
    ].map((m) => m[1]),
  );

  assert.ok(rustCommands.size >= 60, `Expected full command set, found ${rustCommands.size}`);
  assert.deepEqual(
    [...rustCommands].filter((c) => !tsCommands.has(c)).sort(),
    [],
    'Every Rust command must be invoked by src/lib/tauriBridge.ts',
  );
  assert.deepEqual(
    [...tsCommands].filter((c) => !rustCommands.has(c)).sort(),
    [],
    'Every invoked command in src/lib/tauriBridge.ts must exist in Rust generate_handler!',
  );
});

test('Part 18: Rust AppError codes match frontend classifyCommandError safety contracts', async () => {
  const { classifyCommandError, sanitizeDiagnosticText } = await import('./errors');
  const errorRs = readText('src-tauri/src/error.rs');
  const codes = [...errorRs.matchAll(/AppError::[A-Za-z]+\(_\)\s*=>\s*"([A-Z_]+)"/g)].map((m) => m[1]);
  assert.equal(codes.length, 14, `Expected 14 AppError codes, found ${codes.length}`);

  for (const code of ['OUTCOME_UNKNOWN', 'RECOVERY_REQUIRED', 'INTEGRITY_ERROR', 'FILE_ACCESS_ERROR']) {
    assert.ok(codes.includes(code), `Missing expected AppError code ${code}`);
    const diag = classifyCommandError({ code, message: 'simulated detail' });
    assert.equal(diag.retrySafe, false, `${code} must not be marked retrySafe`);
    assert.equal(diag.requiresManualIntervention, true, `${code} must require manual inspection`);
  }

  // Error sanitization must redact secrets while preserving manual-recovery filenames verbatim.
  const msg =
    "Original file preserved as 'local-profile.json.rollback.1234.1700.1' and paper-1.21.4-100.jar.backup.1700.1.jar (rcon.password=TopSecret99, Bearer jwt.abc.xyz).";
  const cleaned = sanitizeDiagnosticText(msg);
  assert.ok(cleaned.includes('local-profile.json.rollback.1234.1700.1'));
  assert.ok(cleaned.includes('paper-1.21.4-100.jar.backup.1700.1.jar'));
  assert.ok(!cleaned.includes('TopSecret99'));
  assert.ok(!cleaned.includes('jwt.abc.xyz'));
  assert.ok(cleaned.includes('[REDACTED]'));
});

test('Part 18: all 6 two-step file-replacement fallbacks escalate rollback-restore failures as RecoveryRequired', () => {
  const targets = [
    'src-tauri/src/server_lifecycle.rs',
    'src-tauri/src/server_instances.rs',
    'src-tauri/src/profile_storage.rs',
    'src-tauri/src/app_settings.rs',
    'src-tauri/src/player_admin.rs',
    'src-tauri/src/backups.rs',
  ];
  for (const rel of targets) {
    const src = readText(rel);
    assert.match(src, /automatic rollback restoration failed/, `${rel} missing honest rollback-failure reporting`);
    assert.match(src, /AppError::RecoveryRequired\(/, `${rel} must escalate rollback-restore failure to RecoveryRequired`);
  }
});

function extractRustFn(src: string, fnName: string): string {
  const start = src.indexOf(`fn ${fnName}(`);
  assert.ok(start >= 0, `Could not find fn ${fnName}`);
  const end = src.indexOf('\n}', start);
  assert.ok(end > start, `Could not find end of fn ${fnName}`);
  return src.slice(start, end + 2);
}

test('Part 18.1: hardened readers use handle-based metadata checks and explicit NotFound matching', () => {
  const backups = readText('src-tauri/src/backups.rs');
  const readTx = extractRustFn(backups, 'read_active_tx_journal');
  assert.match(readTx, /io::ErrorKind::NotFound/);
  assert.match(readTx, /file\.metadata\(\)/);
  assert.match(readTx, /MAX_TX_FILE_BYTES \+ 1/);
  assert.match(readTx, /serde_json::from_slice/);
  assert.match(extractRustFn(backups, 'load_preferences_from_dir'), /file\.metadata\(\)/);

  const lifecycle = readText('src-tauri/src/server_lifecycle.rs');
  const readState = extractRustFn(lifecycle, 'read_server_state_file');
  assert.match(readState, /io::ErrorKind::NotFound/);
  assert.match(readState, /file\.metadata\(\)/);
  assert.match(readState, /MAX_SERVER_STATE_BYTES \+ 1/);

  const appSettings = readText('src-tauri/src/app_settings.rs');
  const loadSettings = extractRustFn(appSettings, 'load_app_settings_unlocked');
  assert.match(loadSettings, /file\.metadata\(\)/);
  assert.match(loadSettings, /MAX_APP_SETTINGS_BYTES \+ 1/);

  const instances = readText('src-tauri/src/server_instances.rs');
  const readMeta = extractRustFn(instances, 'read_record_from_metadata_file');
  assert.match(readMeta, /file\s*\.metadata\(\)/);
  assert.match(readMeta, /MAX_INSTANCE_FILE_BYTES \+ 1/);
  assert.match(readMeta, /serde_json::from_slice/);
});



