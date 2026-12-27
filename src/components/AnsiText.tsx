import React from 'react';
import { ANSI_FG_HEX, parseAnsiSegments } from '../lib/ansi';

interface AnsiTextProps {
  text: string;
  maxChars?: number;
}

/**
 * Renders Minecraft/PaperMC console lines safely as React text nodes with limited ANSI styling.
 * Never interprets console output as HTML or uses dangerouslySetInnerHTML.
 */
export const AnsiText: React.FC<AnsiTextProps> = ({ text, maxChars }) => {
  const { segments, truncated } = parseAnsiSegments(text, maxChars);

  return (
    <>
      {segments.map((seg, idx) => {
        const hasStyle =
          Boolean(seg.fg) ||
          Boolean(seg.bold) ||
          Boolean(seg.dim) ||
          Boolean(seg.italic) ||
          Boolean(seg.underline);
        if (!hasStyle) {
          return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
        }
        const classParts: string[] = [];
        if (seg.bold) classParts.push('font-semibold');
        if (seg.dim) classParts.push('opacity-70');
        if (seg.italic) classParts.push('italic');
        if (seg.underline) classParts.push('underline');
        return (
          <span
            key={idx}
            className={classParts.length > 0 ? classParts.join(' ') : undefined}
            style={seg.fg ? { color: ANSI_FG_HEX[seg.fg] } : undefined}
          >
            {seg.text}
          </span>
        );
      })}
      {truncated && (
        <span className="text-[#707984]"> ... [line truncated]</span>
      )}
    </>
  );
};
