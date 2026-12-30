export type WorkspaceSectionId =
  | 'dashboard'
  | 'java'
  | 'papermc'
  | 'instances'
  | 'console'
  | 'configuration'
  | 'players'
  | 'connectivity'
  | 'backups'
  | 'extensions'
  | 'settings';

export type NavGroupId = 'workspace' | 'management' | 'system';

export interface WorkspaceSection {
  id: WorkspaceSectionId;
  label: string;
  group: NavGroupId;
  stageLabel: string;
  implemented: boolean;
  summary: string;
  emptyStateTitle: string;
  emptyStateDescription: string;
  prerequisites: string[];
}

export const DEFAULT_SECTION_ID: WorkspaceSectionId = 'dashboard';

export const WORKSPACE_SECTIONS: readonly WorkspaceSection[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    group: 'workspace',
    stageLabel: 'Stage 07 · Server Lifecycle',
    implemented: true,
    summary:
      'Desktop workspace overview, Java runtime readiness, PaperMC compatibility, and local server instances.',
    emptyStateTitle: 'No PaperMC server instances configured',
    emptyStateDescription:
      'Open Server Instances to create a local PaperMC server folder, download a verified server JAR, accept the Minecraft EULA, and manage server startup.',
    prerequisites: [
      'Local Java runtime detection and validation',
      'PaperMC version discovery and Java compatibility check',
      'PaperMC server software download and verification',
    ],
  },
  {
    id: 'java',
    label: 'Java Runtime',
    group: 'workspace',
    stageLabel: 'Stage 02 · Active Module',
    implemented: true,
    summary:
      'Read-only Windows Java detection, executable verification, and version inspection.',
    emptyStateTitle: 'No Java installations detected on this system',
    emptyStateDescription:
      'No working Java executables were found in JAVA_HOME, System PATH, or standard Windows installation folders.',
    prerequisites: [],
  },
  {
    id: 'papermc',
    label: 'PaperMC Versions',
    group: 'workspace',
    stageLabel: 'Stage 03 · Active Module',
    implemented: true,
    summary:
      'Discover PaperMC Minecraft releases, inspect available builds, and assess local Java compatibility.',
    emptyStateTitle: 'No PaperMC versions available',
    emptyStateDescription:
      'The PaperMC API did not return any Minecraft versions for the Paper project.',
    prerequisites: [],
  },
  {
    id: 'instances',
    label: 'Server Instances',
    group: 'management',
    stageLabel: 'Stage 07 · Active Module',
    implemented: true,
    summary:
      'Create local PaperMC instances, download verified server JARs, accept the Minecraft EULA, and run controlled server processes.',
    emptyStateTitle: 'No PaperMC server instances created yet',
    emptyStateDescription:
      'Create a dedicated local server instance folder with PaperMC version metadata, Java runtime assignment, and memory settings.',
    prerequisites: [],
  },
  {
    id: 'console',
    label: 'Server Console',
    group: 'management',
    stageLabel: 'Stage 11 · Active Module',
    implemented: true,
    summary:
      'Stream live PaperMC stdout/stderr output with ANSI formatting, search, pause, display clear, direct stdin command submission, and bounded historical log viewing.',
    emptyStateTitle: 'No server instance selected',
    emptyStateDescription:
      'Select or create a PaperMC server instance to inspect live console output and historical log files.',
    prerequisites: [],
  },
  {
    id: 'configuration',
    label: 'Server Configuration',
    group: 'management',
    stageLabel: 'Stages 08–09 · Active Module',
    implemented: true,
    summary:
      'Manage server.properties, beginner settings, configuration backups, and startup/JVM memory settings for the selected PaperMC instance.',
    emptyStateTitle: 'No server instance selected',
    emptyStateDescription:
      'Select or create a PaperMC server instance to edit server.properties, restore configuration backups, and adjust startup memory settings.',
    prerequisites: [],
  },
  {
    id: 'players',
    label: 'Player Management',
    group: 'management',
    stageLabel: 'Stage 12 · Active Module',
    implemented: true,
    summary:
      'Inspect online players, manage whitelist, operators, kicks, and bans safely using live PaperMC commands or verified offline JSON editing.',
    emptyStateTitle: 'No server instance selected',
    emptyStateDescription:
      'Select or create a PaperMC server instance to inspect online players, whitelist entries, operators, bans, and local player history.',
    prerequisites: [],
  },
  {
    id: 'connectivity',
    label: 'Connectivity Assistant',
    group: 'management',
    stageLabel: 'Stage 13 · Active Module',
    implemented: true,
    summary:
      'Read-only guidance for same-network LAN, optional Tailscale/ZeroTier private networks, and advanced direct-connection diagnostics.',
    emptyStateTitle: 'No server instance selected',
    emptyStateDescription:
      'Select or create a PaperMC server instance to inspect connection addresses, bind configuration, and local listening status.',
    prerequisites: [],
  },
  {
    id: 'backups',
    label: 'Backups & Restoration',
    group: 'management',
    stageLabel: 'Stage 14 · Active Module',
    implemented: true,
    summary:
      'Create verified local server backups, validate SHA-256 manifests, manage retention and in-app schedules, and restore safely with crash recovery.',
    emptyStateTitle: 'No server instance selected',
    emptyStateDescription:
      'Select or create a PaperMC server instance to create verified backups, inspect manifests, and restore safely.',
    prerequisites: [],
  },
  {
    id: 'extensions',
    label: 'Add-ons & Extensions',
    group: 'system',
    stageLabel: 'Stage 15 · Scaffolding Only',
    implemented: true,
    summary:
      'Read-only extension manifest scaffolding (metadata only). No extension installation, marketplace, or third-party code execution is active in V1.',
    emptyStateTitle: 'No extension manifests found',
    emptyStateDescription:
      'SHADOW MC HOST validates local module.json metadata inside its managed modules/ folder without executing any extension code.',
    prerequisites: [],
  },
  {
    id: 'settings',
    label: 'Application Settings',
    group: 'system',
    stageLabel: 'Stage 16.1 · Active Module',
    implemented: true,
    summary:
      'Manage desktop-wide preferences, default launch screen, default new-instance memory, read-only storage locations, and diagnostics.',
    emptyStateTitle: 'Application settings require the desktop runtime',
    emptyStateDescription:
      'Persistent application preferences are stored locally in Windows AppData through the Rust backend.',
    prerequisites: [],
  },
] as const;

export const NAV_GROUPS: ReadonlyArray<{ id: NavGroupId; label: string }> = [
  { id: 'workspace', label: 'Overview' },
  { id: 'management', label: 'Server Modules' },
  { id: 'system', label: 'System' },
];

export function getSectionById(id: WorkspaceSectionId): WorkspaceSection {
  return (
    WORKSPACE_SECTIONS.find((section) => section.id === id) ?? WORKSPACE_SECTIONS[0]
  );
}

export function getSectionsByGroup(group: NavGroupId): WorkspaceSection[] {
  return WORKSPACE_SECTIONS.filter((section) => section.group === group);
}

export function getPlannedManagementSections(): WorkspaceSection[] {
  return WORKSPACE_SECTIONS.filter((section) => !section.implemented);
}
