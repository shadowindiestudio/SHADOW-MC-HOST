export type AnsiColorKey =
  | 'black'
  | 'red'
  | 'green'
  | 'yellow'
  | 'blue'
  | 'magenta'
  | 'cyan'
  | 'white'
  | 'bright_black'
  | 'bright_red'
  | 'bright_green'
  | 'bright_yellow'
  | 'bright_blue'
  | 'bright_magenta'
  | 'bright_cyan'
  | 'bright_white';

export interface AnsiTextSegment {
  text: string;
  fg?: AnsiColorKey;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface AnsiParseResult {
  segments: AnsiTextSegment[];
  truncated: boolean;
}

export const DEFAULT_MAX_ANSI_CHARS = 2000;
export const DEFAULT_MAX_ANSI_SEGMENTS = 128;

export const ANSI_FG_HEX: Record<AnsiColorKey, string> = {
  black: '#707984',
  red: '#F85149',
  green: '#3FB950',
  yellow: '#D29922',
  blue: '#58A6FF',
  magenta: '#BC8CFF',
  cyan: '#39C5CF',
  white: '#E6E8EB',
  bright_black: '#9AA3AD',
  bright_red: '#FF7B72',
  bright_green: '#56D364',
  bright_yellow: '#E3B341',
  bright_blue: '#79C0FF',
  bright_magenta: '#D2A8FF',
  bright_cyan: '#56D4DD',
  bright_white: '#FFFFFF',
};

const BASIC_FG_COLORS: Record<number, AnsiColorKey> = {
  30: 'black',
  31: 'red',
  32: 'green',
  33: 'yellow',
  34: 'blue',
  35: 'magenta',
  36: 'cyan',
  37: 'white',
  90: 'bright_black',
  91: 'bright_red',
  92: 'bright_green',
  93: 'bright_yellow',
  94: 'bright_blue',
  95: 'bright_magenta',
  96: 'bright_cyan',
  97: 'bright_white',
};

interface ActiveAnsiStyle {
  fg?: AnsiColorKey;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
}

function sameStyle(a: AnsiTextSegment, b: ActiveAnsiStyle): boolean {
  return (
    a.fg === b.fg &&
    Boolean(a.bold) === b.bold &&
    Boolean(a.dim) === b.dim &&
    Boolean(a.italic) === b.italic &&
    Boolean(a.underline) === b.underline
  );
}

function isUnsafeControlOrBidi(codePoint: number): boolean {
  if (codePoint < 0x20) {
    return codePoint !== 0x09;
  }
  if (codePoint === 0x7f || (codePoint >= 0x80 && codePoint <= 0x9f)) {
    return true;
  }
  return (
    (codePoint >= 0x202a && codePoint <= 0x202e) ||
    (codePoint >= 0x2066 && codePoint <= 0x2069)
  );
}

function isPrintableCodePoint(codePoint: number): boolean {
  return !isUnsafeControlOrBidi(codePoint);
}

function applySgrParams(params: string, style: ActiveAnsiStyle): void {
  if (params.length === 0) {
    style.fg = undefined;
    style.bold = false;
    style.dim = false;
    style.italic = false;
    style.underline = false;
    return;
  }

  const parts = params.split(';');
  let i = 0;
  while (i < parts.length) {
    const raw = parts[i];
    const num = raw === '' ? 0 : Number.parseInt(raw, 10);
    if (!Number.isFinite(num) || num < 0) {
      i += 1;
      continue;
    }

    if (num === 0) {
      style.fg = undefined;
      style.bold = false;
      style.dim = false;
      style.italic = false;
      style.underline = false;
    } else if (num === 1) {
      style.bold = true;
    } else if (num === 2) {
      style.dim = true;
    } else if (num === 3) {
      style.italic = true;
    } else if (num === 4) {
      style.underline = true;
    } else if (num === 22) {
      style.bold = false;
      style.dim = false;
    } else if (num === 23) {
      style.italic = false;
    } else if (num === 24) {
      style.underline = false;
    } else if (num === 39) {
      style.fg = undefined;
    } else if (num in BASIC_FG_COLORS) {
      style.fg = BASIC_FG_COLORS[num];
    } else if (num === 38 || num === 48) {
      // Skip extended 256-color (38;5;n) or truecolor (38;2;r;g;b) safely without garbage.
      const mode = Number.parseInt(parts[i + 1] ?? '', 10);
      if (mode === 5) {
        if (num === 38) {
          const idx = Number.parseInt(parts[i + 2] ?? '', 10);
          if (Number.isInteger(idx) && idx >= 0 && idx <= 15) {
            style.fg = BASIC_FG_COLORS[idx < 8 ? 30 + idx : 90 + (idx - 8)];
          }
        }
        i += 2;
      } else if (mode === 2) {
        i += 4;
      }
    }
    i += 1;
  }
}

/**
 * Safely parses Minecraft/PaperMC ANSI escape sequences into React-safe plain text segments.
 * Never produces HTML strings. Strips unsupported CSI/OSC/control sequences and bounds both
 * total character output and segment count so pathological lines cannot stall the desktop UI.
 */
export function parseAnsiSegments(
  input: string,
  maxChars: number = DEFAULT_MAX_ANSI_CHARS,
  maxSegments: number = DEFAULT_MAX_ANSI_SEGMENTS,
): AnsiParseResult {
  const charCap = Math.max(1, maxChars);
  const segCap = Math.max(1, maxSegments);
  const segments: AnsiTextSegment[] = [];
  const style: ActiveAnsiStyle = {
    fg: undefined,
    bold: false,
    dim: false,
    italic: false,
    underline: false,
  };

  let buf = '';
  let totalChars = 0;
  let truncated = false;

  const flush = () => {
    if (buf.length === 0) {
      return;
    }
    const prev = segments[segments.length - 1];
    if (prev && sameStyle(prev, style)) {
      prev.text += buf;
    } else if (segments.length < segCap) {
      const seg: AnsiTextSegment = { text: buf };
      if (style.fg) seg.fg = style.fg;
      if (style.bold) seg.bold = true;
      if (style.dim) seg.dim = true;
      if (style.italic) seg.italic = true;
      if (style.underline) seg.underline = true;
      segments.push(seg);
    } else {
      truncated = true;
    }
    buf = '';
  };

  let i = 0;
  const len = input.length;

  while (i < len) {
    if (totalChars >= charCap) {
      truncated = true;
      break;
    }

    const code = input.charCodeAt(i);
    if (code === 0x1b || code === 0x9b) {
      const isC1Csi = code === 0x9b;
      const next = !isC1Csi && i + 1 < len ? input.charCodeAt(i + 1) : -1;
      // CSI sequence: (ESC [ | 0x9B) <params 0x20..0x3F> <final 0x40..0x7E>
      if (isC1Csi || next === 0x5b) {
        const paramStart = isC1Csi ? i + 1 : i + 2;
        let j = paramStart;
        let foundFinal = false;
        let paramsTooLong = false;
        while (j < len) {
          const c = input.charCodeAt(j);
          if (c >= 0x40 && c <= 0x7e) {
            foundFinal = true;
            if (!isC1Csi && c === 0x6d && !paramsTooLong) {
              // SGR ('m'): apply safe style subset for ESC[ only
              flush();
              applySgrParams(input.slice(paramStart, j), style);
            }
            i = j + 1;
            break;
          }
          if (c < 0x20 || c > 0x3f) {
            // Malformed CSI sequence: stop cleanly without leaking escape bytes.
            i = j;
            foundFinal = true;
            break;
          }
          if (j - paramStart >= 64) {
            paramsTooLong = true;
          }
          j += 1;
        }
        if (!foundFinal) {
          // Unterminated CSI sequence: discard remainder safely.
          i = j;
        }
        continue;
      }
      // OSC sequence: ESC ] ... (BEL or ST)
      if (next === 0x5d) {
        let j = i + 2;
        let closed = false;
        while (j < len) {
          const c = input.charCodeAt(j);
          if (c === 0x07) {
            i = j + 1;
            closed = true;
            break;
          }
          if (c === 0x1b && j + 1 < len && input.charCodeAt(j + 1) === 0x5c) {
            i = j + 2;
            closed = true;
            break;
          }
          j += 1;
        }
        if (!closed) {
          i = j;
        }
        continue;
      }
      // Single-char or incomplete ESC sequence: drop safely.
      i += next === -1 ? 1 : 2;
      continue;
    }

    const cp = input.codePointAt(i) ?? code;
    const step = cp > 0xffff ? 2 : 1;
    if (isPrintableCodePoint(cp)) {
      buf += input.slice(i, i + step);
      totalChars += 1;
    }
    i += step;
  }

  flush();
  return { segments, truncated };
}

/**
 * Returns plain searchable text with ANSI escape sequences and unsafe control/bidi chars removed
 * without dropping trailing text due to high SGR segment counts.
 */
export function stripAnsiForSearch(input: string): string {
  const len = input.length;
  let out = '';
  let i = 0;

  while (i < len) {
    const code = input.charCodeAt(i);
    if (code === 0x1b || code === 0x9b) {
      const isC1Csi = code === 0x9b;
      const next = !isC1Csi && i + 1 < len ? input.charCodeAt(i + 1) : -1;
      if (isC1Csi || next === 0x5b) {
        let j = isC1Csi ? i + 1 : i + 2;
        while (j < len) {
          const c = input.charCodeAt(j);
          if (c >= 0x40 && c <= 0x7e) {
            i = j + 1;
            break;
          }
          if (c < 0x20 || c > 0x3f) {
            i = j;
            break;
          }
          j += 1;
        }
        if (j >= len) {
          i = j;
        }
        continue;
      }
      if (next === 0x5d) {
        let j = i + 2;
        let closed = false;
        while (j < len) {
          const c = input.charCodeAt(j);
          if (c === 0x07) {
            i = j + 1;
            closed = true;
            break;
          }
          if (c === 0x1b && j + 1 < len && input.charCodeAt(j + 1) === 0x5c) {
            i = j + 2;
            closed = true;
            break;
          }
          j += 1;
        }
        if (!closed) {
          i = j;
        }
        continue;
      }
      i += next === -1 ? 1 : 2;
      continue;
    }

    const cp = input.codePointAt(i) ?? code;
    const step = cp > 0xffff ? 2 : 1;
    if (isPrintableCodePoint(cp)) {
      out += input.slice(i, i + step);
    }
    i += step;
  }

  return out;
}

/**
 * Formats an epoch millisecond timestamp as local HH:MM:SS, or '—' when unavailable.
 */
export function formatConsoleTimestamp(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) {
    return '—';
  }
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) {
    return '—';
  }
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}
