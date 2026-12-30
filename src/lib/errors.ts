export type ErrorCategory =
  | 'validation'
  | 'permission_denied'
  | 'not_found'
  | 'file_access'
  | 'network_unavailable'
  | 'download_failure'
  | 'integrity_failure'
  | 'process_failure'
  | 'cancelled'
  | 'already_running'
  | 'state_conflict'
  | 'recovery_required'
  | 'unsupported_environment'
  | 'outcome_unknown'
  | 'internal';

export type OperationOutcomeKind =
  | 'failed'
  | 'cancelled'
  | 'outcome_unknown'
  | 'recovery_required'
  | 'recovery_completed'
  | 'manual_intervention_required';

export interface ErrorLike {
  code: string;
  message: string;
}

export interface UserFacingErrorDiagnostic {
  category: ErrorCategory;
  outcomeKind: OperationOutcomeKind;
  title: string;
  plainExplanation: string;
  dataSafetyNote: string;
  retrySafe: boolean;
  requiresManualIntervention: boolean;
  nextStep: string;
  technicalCode: string;
  sanitizedDetail: string;
}

const MAX_SANITIZED_CHARS = 600;

const SENSITIVE_KV_PATTERN =
  /(?<![A-Za-z0-9])(rcon\.password|rcon_password|rcon-password|rconPassword|access_token|access-token|accessToken|refresh_token|refresh-token|refreshToken|api_key|api-key|apiKey|apikey|password|secret|token)(["']?\s*[=:]\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;)'"\]}]+)/gi;

const BEARER_PATTERN =
  /(?<![A-Za-z0-9])(bearer\s+)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;)'"\]}]+)/gi;

/**
 * Strips control/bidi characters, redacts common credential/token patterns
 * (before truncation so partial secrets cannot leak), and caps message length
 * before presenting errors in the UI.
 */
export function sanitizeDiagnosticText(raw: string): string {
  const withoutControls = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F-\u009F\u2028-\u202E\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  let redacted = withoutControls.replace(
    SENSITIVE_KV_PATTERN,
    (_full, key: string, sep: string, value: string) => {
      const q =
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
          ? value[0]
          : '';
      return q ? `${key}${sep}${q}[REDACTED]${q}` : `${key}${sep}[REDACTED]`;
    },
  );
  redacted = redacted.replace(BEARER_PATTERN, '$1[REDACTED]');

  if (redacted.length > MAX_SANITIZED_CHARS) {
    return `${redacted.slice(0, MAX_SANITIZED_CHARS)}…`;
  }
  return redacted.length > 0 ? redacted : 'An unexpected error occurred.';
}

/**
 * Classifies a backend/IPC error into honest user-facing guidance without
 * falsely claiming data safety or collapsing uncertain outcomes into failure.
 */
export function classifyCommandError(error: ErrorLike): UserFacingErrorDiagnostic {
  const code = (error.code || 'UNKNOWN_ERROR').trim().toUpperCase();
  const sanitizedDetail = sanitizeDiagnosticText(error.message || '');
  const lower = sanitizedDetail.toLowerCase();

  if (code === 'OPERATION_CANCELLED' || code === 'CANCELLED') {
    return {
      category: 'cancelled',
      outcomeKind: 'cancelled',
      title: 'Operation Cancelled',
      plainExplanation: 'The requested action was cancelled before finishing.',
      dataSafetyNote:
        'Check the current state before continuing; cancellation does not guarantee zero partial work for disk operations.',
      retrySafe: true,
      requiresManualIntervention: false,
      nextStep: 'Review the item status, then start the operation again if still needed.',
      technicalCode: code,
      sanitizedDetail,
    };
  }

  if (code === 'OUTCOME_UNKNOWN' || code === 'UNKNOWN_OUTCOME') {
    return {
      category: 'outcome_unknown',
      outcomeKind: 'outcome_unknown',
      title: 'Outcome Uncertain',
      plainExplanation:
        'SHADOW MC HOST could not confirm whether this operation succeeded or stopped partway through.',
      dataSafetyNote:
        'Existing server or world data safety cannot be guaranteed until you inspect the current state.',
      retrySafe: false,
      requiresManualIntervention: true,
      nextStep:
        'Do not blindly retry. Refresh status and inspect logs or recovery notices first.',
      technicalCode: code,
      sanitizedDetail,
    };
  }

  if (
    code === 'RECOVERY_REQUIRED' ||
    lower.includes('manual recovery') ||
    lower.includes('recovery required')
  ) {
    return {
      category: 'recovery_required',
      outcomeKind: 'manual_intervention_required',
      title: 'Manual Recovery Required',
      plainExplanation:
        'An interrupted or ambiguous operation left files that SHADOW MC HOST refused to overwrite automatically.',
      dataSafetyNote:
        'Preserved recovery folders were kept intact so you do not lose data.',
      retrySafe: false,
      requiresManualIntervention: true,
      nextStep:
        'Review the recovery notice and preserved paths before starting the server or retrying.',
      technicalCode: code,
      sanitizedDetail,
    };
  }

  if (
    code === 'INTEGRITY_ERROR' ||
    lower.includes('sha-256') ||
    lower.includes('checksum') ||
    lower.includes('hash mismatch')
  ) {
    return {
      category: 'integrity_failure',
      outcomeKind: 'failed',
      title: 'Integrity Verification Failed',
      plainExplanation:
        'One or more files did not match their expected SHA-256 checksum or structure.',
      dataSafetyNote:
        'SHADOW MC HOST blocked using or trusting the unverified files. Check whether your original server files remain intact before making changes.',
      retrySafe: false,
      requiresManualIntervention: true,
      nextStep:
        'Do not restore or run damaged files. Inspect details or select a verified backup.',
      technicalCode: code,
      sanitizedDetail,
    };
  }

  if (
    code === 'PERMISSION_DENIED' ||
    lower.includes('permission denied') ||
    lower.includes('access is denied')
  ) {
    return {
      category: 'permission_denied',
      outcomeKind: 'failed',
      title: 'Permission Denied',
      plainExplanation:
        'Windows blocked access to a required file or directory.',
      dataSafetyNote:
        'Data safety could not be verified for the blocked step because Windows denied access.',
      retrySafe: true,
      requiresManualIntervention: true,
      nextStep:
        'Close programs holding the file open (such as another Minecraft server or antivirus scanner), check folder permissions, and try again.',
      technicalCode: code,
      sanitizedDetail,
    };
  }

  if (code === 'NOT_FOUND' || code === 'VERSION_NOT_FOUND') {
    return {
      category: 'not_found',
      outcomeKind: 'failed',
      title: 'Required Resource Not Found',
      plainExplanation:
        'The requested file, folder, backup, or version could not be found.',
      dataSafetyNote:
        'No replacement files were written by this failed lookup.',
      retrySafe: true,
      requiresManualIntervention: false,
      nextStep:
        'Refresh the view to confirm current files and versions before trying again.',
      technicalCode: code,
      sanitizedDetail,
    };
  }

  if (code === 'STATE_CONFLICT' || code === 'BACKUP_BUSY') {
    return {
      category: 'state_conflict',
      outcomeKind: 'failed',
      title: 'Another Operation Is Running',
      plainExplanation:
        'This action was blocked to prevent overlapping changes to the same server instance.',
      dataSafetyNote:
        'The active operation was left undisturbed and existing data was not modified by this blocked request.',
      retrySafe: true,
      requiresManualIntervention: false,
      nextStep:
        'Wait for the current server, download, or backup operation to finish, then try again.',
      technicalCode: code,
      sanitizedDetail,
    };
  }

  if (
    code === 'DESKTOP_RUNTIME_REQUIRED' ||
    code === 'UNSUPPORTED_ENVIRONMENT'
  ) {
    return {
      category: 'unsupported_environment',
      outcomeKind: 'failed',
      title: 'Desktop Runtime Required',
      plainExplanation:
        'This operation requires the native Windows Tauri desktop app and cannot run in browser preview mode.',
      dataSafetyNote: 'No local files or server data were accessed or modified.',
      retrySafe: false,
      requiresManualIntervention: false,
      nextStep: 'Open SHADOW MC HOST as the Windows desktop application to use this feature.',
      technicalCode: code,
      sanitizedDetail,
    };
  }

  if (code === 'INVALID_INPUT' || code === 'INVALID_PAYLOAD') {
    return {
      category: 'validation',
      outcomeKind: 'failed',
      title: 'Invalid Request or Input',
      plainExplanation:
        'The request did not pass validation checks and was rejected before making changes.',
      dataSafetyNote:
        code === 'INVALID_INPUT'
          ? 'Because validation rejected the request early, this error did not modify server data.'
          : 'The desktop backend returned an unexpected payload; check status before retrying.',
      retrySafe: code === 'INVALID_INPUT',
      requiresManualIntervention: code === 'INVALID_PAYLOAD',
      nextStep:
        code === 'INVALID_INPUT'
          ? 'Correct the highlighted input and try again.'
          : 'Refresh the view and retry once.',
      technicalCode: code,
      sanitizedDetail,
    };
  }

  if (code === 'NETWORK_ERROR' || code === 'API_RESPONSE_ERROR') {
    return {
      category: 'network_unavailable',
      outcomeKind: 'failed',
      title: 'Network or Service Error',
      plainExplanation:
        'SHADOW MC HOST could not reach or validate a response from the remote service.',
      dataSafetyNote: 'Local server and world files were not modified by the failed request.',
      retrySafe: true,
      requiresManualIntervention: false,
      nextStep: 'Check your internet connection and retry in a moment.',
      technicalCode: code,
      sanitizedDetail,
    };
  }

  if (code === 'FILE_ACCESS_ERROR' || code === 'IO_ERROR') {
    return {
      category: 'file_access',
      outcomeKind: 'failed',
      title: 'File Access Failed',
      plainExplanation:
        'A local filesystem operation failed (for example due to a locked file or low disk space).',
      dataSafetyNote:
        'Inspect the current status before assuming files are unchanged; interrupted writes may leave partial files.',
      retrySafe: false,
      requiresManualIntervention: true,
      nextStep:
        'Check free disk space, ensure the server is stopped, and refresh to inspect the current state.',
      technicalCode: code,
      sanitizedDetail,
    };
  }

  return {
    category: 'internal',
    outcomeKind: 'failed',
    title: 'Unexpected Error',
    plainExplanation:
      'An unexpected error stopped this action from completing.',
    dataSafetyNote:
      'Existing server data safety cannot be guaranteed automatically after an unexpected error.',
    retrySafe: false,
    requiresManualIntervention: true,
    nextStep:
      'Refresh the view to confirm your current state, and review Advanced diagnostics if the issue persists.',
    technicalCode: code,
    sanitizedDetail,
  };
}
