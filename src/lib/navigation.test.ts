import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SECTION_ID,
  WORKSPACE_SECTIONS,
  getPlannedManagementSections,
  getSectionById,
  getSectionsByGroup,
} from './navigation';

test('workspace defines all 8 navigation sections including Java Runtime', () => {
  assert.equal(WORKSPACE_SECTIONS.length, 8);
  const ids = WORKSPACE_SECTIONS.map((s) => s.id);
  assert.deepEqual(ids, [
    'dashboard',
    'java',
    'instances',
    'console',
    'configuration',
    'players',
    'backups',
    'settings',
  ]);
});

test('dashboard and java are implemented in Stage 02', () => {
  const implemented = WORKSPACE_SECTIONS.filter((s) => s.implemented).map(
    (s) => s.id,
  );
  assert.deepEqual(implemented, ['dashboard', 'java']);
  assert.equal(getPlannedManagementSections().length, 6);
});

test('getSectionById returns exact match or defaults to dashboard', () => {
  assert.equal(getSectionById(DEFAULT_SECTION_ID).label, 'Dashboard');
  assert.equal(getSectionById('java').label, 'Java Runtime');
  assert.equal(getSectionById('backups').label, 'Backups & Restoration');
  assert.equal(getSectionsByGroup('management').length, 5);
});
