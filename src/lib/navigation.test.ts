import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SECTION_ID,
  WORKSPACE_SECTIONS,
  getPlannedManagementSections,
  getSectionById,
  getSectionsByGroup,
} from './navigation';

test('workspace defines all 11 navigation sections including Stage 15 Add-ons & Extensions scaffolding', () => {
  assert.equal(WORKSPACE_SECTIONS.length, 11);
  const ids = WORKSPACE_SECTIONS.map((s) => s.id);
  assert.deepEqual(ids, [
    'dashboard',
    'java',
    'papermc',
    'instances',
    'console',
    'configuration',
    'players',
    'connectivity',
    'backups',
    'extensions',
    'settings',
  ]);
});

test('all 11 workspace sections are implemented including Server Configuration and Application Settings', () => {
  const implemented = WORKSPACE_SECTIONS.filter((s) => s.implemented).map(
    (s) => s.id,
  );
  assert.deepEqual(implemented, [
    'dashboard',
    'java',
    'papermc',
    'instances',
    'console',
    'configuration',
    'players',
    'connectivity',
    'backups',
    'extensions',
    'settings',
  ]);
  assert.equal(getPlannedManagementSections().length, 0);
});

test('getSectionById returns exact match or defaults to dashboard', () => {
  assert.equal(getSectionById(DEFAULT_SECTION_ID).label, 'Dashboard');
  assert.equal(getSectionById('java').label, 'Java Runtime');
  assert.equal(getSectionById('papermc').label, 'PaperMC Versions');
  assert.equal(getSectionById('configuration').label, 'Server Configuration');
  assert.equal(getSectionById('configuration').stageLabel, 'Stages 08–09 · Active Module');
  assert.equal(getSectionById('connectivity').label, 'Connectivity Assistant');
  assert.equal(getSectionById('backups').label, 'Backups & Restoration');
  assert.equal(getSectionById('extensions').label, 'Add-ons & Extensions');
  assert.equal(getSectionById('settings').label, 'Application Settings');
  assert.equal(getSectionById('settings').stageLabel, 'Stage 16.1 · Active Module');
  assert.equal(getSectionsByGroup('management').length, 6);
  assert.equal(getSectionsByGroup('system').length, 2);
});

test('dashboard navigation copy does not contain stale pre-Stage-07 upcoming stages wording', () => {
  const dashboard = getSectionById('dashboard');
  assert.doesNotMatch(dashboard.emptyStateDescription, /upcoming stages/i);
  assert.match(dashboard.emptyStateDescription, /Server Instances/i);
});

