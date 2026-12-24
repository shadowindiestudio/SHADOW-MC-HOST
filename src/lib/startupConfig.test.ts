import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BALANCED_PRESET_FLAGS,
  DEFAULT_PRESET_DESCRIPTORS,
  MAX_JVM_ARGS_COUNT,
  assessHostMemoryWarning,
  buildEffectiveLaunchArgs,
  formatMiBAsGiB,
  getEffectiveJvmFlags,
  parseJvmArgsText,
  validateInstanceStartupConfigSnapshot,
  validateJvmArgsList,
  validateSingleJvmArg,
  validateStartupConfigDraft,
} from './startupConfig';

test('parseJvmArgsText splits whitespace cleanly and handles empty strings', () => {
  assert.deepEqual(parseJvmArgsText('   '), []);
  assert.deepEqual(
    parseJvmArgsText('  -XX:+UseG1GC\n\t-XX:MaxGCPauseMillis=150   -Xss1M  '),
    ['-XX:+UseG1GC', '-XX:MaxGCPauseMillis=150', '-Xss1M'],
  );
});

test('validateSingleJvmArg accepts safe allowlisted flags and rejects dangerous categories', () => {
  for (const good of [
    '-XX:+UseG1GC',
    '-XX:-DisableExplicitGC',
    '-XX:MaxGCPauseMillis=200',
    '-XX:G1HeapRegionSize=8M',
    '-Xss1M',
    '-Xmn512m',
    '-server',
    '-Xnoclassgc',
    '-Dfile.encoding=UTF-8',
    '-Djava.awt.headless=true',
    '-Dpaper.ignoreJavaVersion=true',
  ]) {
    assert.equal(validateSingleJvmArg(good), null, `expected '${good}' to be allowed`);
  }

  for (const bad of [
    '',
    '-javaagent:evil.jar',
    '-agentpath:evil.dll',
    '-agentlib:jdwp=transport=dt_socket',
    '-Xdebug',
    '-Xrunjdwp:transport=dt_socket',
    '@args.txt',
    '-cp',
    '-cp:foo.jar',
    '-classpath=foo.jar',
    '--class-path=foo.jar',
    '-Xbootclasspath/a:evil.jar',
    '-jar',
    '--jar',
    '-p',
    '--module-path=mods',
    '--patch-module=java.base=evil',
    '--add-opens=java.base/java.lang=ALL-UNNAMED',
    '--add-exports=java.base/sun.misc=ALL-UNNAMED',
    '-Xms2G',
    '-Xmx4G',
    '-Xlog:gc*:file=gc.log',
    '-Xloggc:gc.log',
    '-Xshare:dump',
    '-verbose:class',
    '-XX:OnOutOfMemoryError=calc.exe',
    '-XX:OnError=cmd.exe',
    '-XX:ErrorFile=hs_err.log',
    '-XX:HeapDumpPath=dump.hprof',
    '-XX:DumpLoadedClassList=classes.lst',
    '-XX:+UnlockExperimentalVMOptions',
    '-XX:+UnlockDiagnosticVMOptions',
    '-XX:ArchiveClassesAtExit=app.jsa',
    '-XX:VMOptionsFile=opts.txt',
    '-Djava.security.manager=allow',
    '-Duser.dir=C:/Windows',
    'paper.jar',
    '-XX:+UseG1GC;calc',
    '-Xss0M',
    '-Xss123',
  ]) {
    assert.notEqual(
      validateSingleJvmArg(bad),
      null,
      `expected '${bad}' to be rejected`,
    );
  }
});

test('validateJvmArgsList blocks duplicates, conflicting GC selectors, and count overflow', () => {
  assert.equal(validateJvmArgsList(['-XX:+UseG1GC', '-XX:+useg1gc']).valid, false);
  assert.equal(validateJvmArgsList(['-XX:+UseG1GC', '-XX:+UseZGC']).valid, false);

  const tooMany = Array.from({ length: MAX_JVM_ARGS_COUNT + 1 }, (_, i) => `-XX:ReservedCodeCacheSize=${i + 1}M`);
  assert.equal(validateJvmArgsList(tooMany).valid, false);

  const ok = validateJvmArgsList(['-XX:+UseG1GC', '-XX:MaxGCPauseMillis=150']);
  assert.equal(ok.valid, true);
  assert.equal(ok.args.length, 2);
});

test('presets and buildEffectiveLaunchArgs preserve shell-free launch order', () => {
  assert.deepEqual(getEffectiveJvmFlags('conservative', ['-XX:+UseZGC']), []);
  assert.deepEqual(getEffectiveJvmFlags('balanced', ['-XX:+UseZGC']), [...BALANCED_PRESET_FLAGS]);
  assert.deepEqual(getEffectiveJvmFlags('custom', ['-XX:+UseZGC']), ['-XX:+UseZGC']);

  const args = buildEffectiveLaunchArgs(
    2048,
    4096,
    'balanced',
    [],
    'paper-1.21.4-120.jar',
  );
  assert.equal(args[0], '-Xms2048M');
  assert.equal(args[1], '-Xmx4096M');
  assert.ok(args.includes('-XX:+UseG1GC'));
  assert.deepEqual(args.slice(-3), ['-jar', 'paper-1.21.4-120.jar', 'nogui']);

  // Non-custom presets reject custom args
  assert.notEqual(validateStartupConfigDraft(1024, 2048, 'conservative', ['-XX:+UseG1GC']), null);
  assert.notEqual(validateStartupConfigDraft(1024, 2048, 'balanced', ['-XX:+UseZGC']), null);
  assert.equal(validateStartupConfigDraft(1024, 2048, 'custom', ['-XX:+UseG1GC']), null);
});

test('assessHostMemoryWarning warns when allocation exceeds free RAM or 75% of total RAM', () => {
  assert.equal(formatMiBAsGiB(4096), '4 GiB');
  assert.equal(formatMiBAsGiB(6144), '6 GiB');
  assert.equal(formatMiBAsGiB(1536), '1.5 GiB');

  assert.equal(assessHostMemoryWarning(4096, null), null);
  assert.equal(
    assessHostMemoryWarning(4096, { totalMb: 16384, availableMb: 10240, source: 'test' }),
    null,
  );
  assert.match(
    assessHostMemoryWarning(6144, { totalMb: 16384, availableMb: 4096, source: 'test' }) ?? '',
    /exceeds currently available system RAM/i,
  );
  assert.match(
    assessHostMemoryWarning(14336, { totalMb: 16384, availableMb: 15000, source: 'test' }) ?? '',
    /over 75% of detected system RAM/i,
  );
});

test('validateInstanceStartupConfigSnapshot rejects tampered jvmArgs and non-custom mismatches', () => {
  const base = {
    instanceId: 'inst_startup_01',
    instanceName: 'Survival One',
    memoryMinMb: 1024,
    memoryMaxMb: 2048,
    startupPreset: 'balanced',
    jvmArgs: [],
    effectiveJvmArgs: [...BALANCED_PRESET_FLAGS],
    effectiveLaunchArgs: ['-Xms1024M', '-Xmx2048M', ...BALANCED_PRESET_FLAGS, '-jar', 'paper.jar', 'nogui'],
    selectedJavaId: 'java_21',
    selectedJavaPath: 'C:\\Java\\21\\bin\\java.exe',
    selectedJavaMajor: 21,
    serverJarName: 'paper.jar',
    serverRunning: false,
    hostMemory: { totalMb: 16384, availableMb: 9216, source: 'Windows GlobalMemoryStatusEx' },
    presets: DEFAULT_PRESET_DESCRIPTORS.map((p) => ({ ...p, flags: [...p.flags] })),
    updatedAtEpochMs: 1734000000000,
  };

  assert.ok(validateInstanceStartupConfigSnapshot(base));
  assert.equal(
    validateInstanceStartupConfigSnapshot({ ...base, jvmArgs: ['-XX:+UseZGC'] }),
    null,
  );
  assert.equal(
    validateInstanceStartupConfigSnapshot({
      ...base,
      startupPreset: 'custom',
      jvmArgs: ['-javaagent:evil.jar'],
    }),
    null,
  );
});
