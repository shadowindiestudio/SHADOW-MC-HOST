export type WorkspaceSectionId =
  | 'dashboard'
  | 'java'
  | 'papermc'
  | 'instances'
  | 'console'
  | 'configuration'
  | 'players'
  | 'backups'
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
    stageLabel: 'Stage 03 · PaperMC & Java Compatibility',
    implemented: true,
    summary:
      'Desktop workspace overview, Java runtime readiness, and PaperMC version discovery.',
    emptyStateTitle: 'No PaperMC server instances configured',
    emptyStateDescription:
      'Server downloading, instance creation, and startup controls will be added in upcoming stages once PaperMC version compatibility is verified.',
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
    stageLabel: 'Planned module',
    implemented: false,
    summary:
      'Create, organize, start, stop, and monitor local PaperMC server directories on Windows.',
    emptyStateTitle: 'Server instance management is not yet implemented',
    emptyStateDescription:
      'This workspace will list your local PaperMC server folders, allocated memory settings, port assignments, and process controls once PaperMC download and setup is built.',
    prerequisites: [
      'PaperMC build download and local folder setup',
      'Safe child-process lifecycle management',
    ],
  },
  {
    id: 'console',
    label: 'Server Console',
    group: 'management',
    stageLabel: 'Planned module',
    implemented: false,
    summary:
      'Inspect live server stdout/stderr logs and send validated commands to a running instance.',
    emptyStateTitle: 'Live server console is not yet implemented',
    emptyStateDescription:
      'Real-time console streaming and RCON command dispatch will become available after server process management is implemented.',
    prerequisites: [
      'Managed PaperMC process execution',
      'Structured stdout/stderr log streaming from Rust',
      'Authenticated local RCON communication',
    ],
  },
  {
    id: 'configuration',
    label: 'Server Configuration',
    group: 'management',
    stageLabel: 'Planned module',
    implemented: false,
    summary:
      'Inspect and safely edit server.properties settings, ports, and world defaults.',
    emptyStateTitle: 'Server configuration editor is not yet implemented',
    emptyStateDescription:
      'Guided editing for server.properties, port availability checks, and startup memory flags will be introduced once server instances can be created.',
    prerequisites: [
      'Safe server.properties parser and writer',
      'Local TCP/UDP port availability check',
      'Input validation before saving configuration files',
    ],
  },
  {
    id: 'players',
    label: 'Player Management',
    group: 'management',
    stageLabel: 'Planned module',
    implemented: false,
    summary:
      'Manage active players, operators, whitelists, and server bans through safe controls.',
    emptyStateTitle: 'Player administration is not yet implemented',
    emptyStateDescription:
      'Whitelist, operator, and ban list controls will connect to server JSON files and RCON once core server management is active.',
    prerequisites: [
      'Running server process or RCON connection',
      'Safe reading and updating of ops.json, whitelist.json, and ban lists',
    ],
  },
  {
    id: 'backups',
    label: 'Backups & Restoration',
    group: 'management',
    stageLabel: 'Planned module',
    implemented: false,
    summary:
      'Create local world archives, verify backup integrity, and restore server data safely.',
    emptyStateTitle: 'Backup and restoration engine is not yet implemented',
    emptyStateDescription:
      'Scheduled and manual world backups with integrity verification will be added to protect your local server files from accidental data loss.',
    prerequisites: [
      'Configured local server instance directory',
      'Safe archive creation and checksum verification',
      'Pre-restore safety checks while server is stopped',
    ],
  },
  {
    id: 'settings',
    label: 'Application Settings',
    group: 'system',
    stageLabel: 'Planned module',
    implemented: false,
    summary:
      'Desktop application preferences, default storage paths, and runtime environment details.',
    emptyStateTitle: 'Persistent application preferences are not yet implemented',
    emptyStateDescription:
      'Configurable default workspace directories, Java path overrides, and desktop behavior preferences will be stored locally in an upcoming stage.',
    prerequisites: [
      'Local application config file schema in Rust',
      'Validated directory selection via Tauri dialog plugin',
    ],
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
