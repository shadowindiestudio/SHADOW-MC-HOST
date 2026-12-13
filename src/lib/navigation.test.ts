import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SECTION_ID,
  WORKSPACE_SECTIONS,
  getPlannedManagementSections,
  getSectionById,
  getSectionsByGroup,
} from './navigation';

test('workspace defines all 7 planned functional sections', () => {
  assert.equal(WORKSPACE_SECTIONS.length, 7);
  const ids = WORKSPACE_SECTIONS.map((s) => s.id);
  assert.deepEqual(ids, [
    'dashboard',
    'instances',
    'console',
    'configuration',
    'players',
    'backups',
    'settings',
  ]);
});

test('only dashboard is marked implemented in Stage 01', () => {
  const implemented = WORKSPACE_SECTIONS.filter((s) => s.implemented).map(
    (s) => s.id,
  );
  assert.deepEqual(implemented, ['dashboard']);
  assert.equal(getPlannedManagementSections().length, 6);
});

test('getSectionById returns exact match or defaults to dashboard', () => {
  assert.equal(getSectionById(DEFAULT_SECTION_ID).label, 'Dashboard');
  assert.equal(getSectionById('backups').label, 'Backups & Restoration');
  assert.equal(getSectionsByGroup('management').length, 5);
});
