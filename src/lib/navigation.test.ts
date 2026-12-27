import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SECTION_ID,
  WORKSPACE_SECTIONS,
  getPlannedManagementSections,
  getSectionById,
  getSectionsByGroup,
} from './navigation';

test('workspace defines all 9 navigation sections including Java Runtime and PaperMC Versions', () => {
  assert.equal(WORKSPACE_SECTIONS.length, 9);
  const ids = WORKSPACE_SECTIONS.map((s) => s.id);
  assert.deepEqual(ids, [
    'dashboard',
    'java',
    'papermc',
    'instances',
    'console',
    'configuration',
    'players',
    'backups',
    'settings',
  ]);
});

test('dashboard, java, papermc, instances, console, and players are implemented while 3 future modules stay planned', () => {
  const implemented = WORKSPACE_SECTIONS.filter((s) => s.implemented).map(
    (s) => s.id,
  );
  assert.deepEqual(implemented, [
    'dashboard',
    'java',
    'papermc',
    'instances',
    'console',
    'players',
  ]);
  assert.equal(getPlannedManagementSections().length, 3);
});

test('getSectionById returns exact match or defaults to dashboard', () => {
  assert.equal(getSectionById(DEFAULT_SECTION_ID).label, 'Dashboard');
  assert.equal(getSectionById('java').label, 'Java Runtime');
  assert.equal(getSectionById('papermc').label, 'PaperMC Versions');
  assert.equal(getSectionById('backups').label, 'Backups & Restoration');
  assert.equal(getSectionsByGroup('management').length, 5);
});
