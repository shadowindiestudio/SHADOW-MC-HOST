import React from 'react';

interface BrandMarkProps {
  className?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ className = 'w-7 h-7' }) => {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Deepslate frame */}
      <rect
        x="2"
        y="2"
        width="28"
        height="28"
        rx="4"
        fill="#12171D"
        stroke="#27313E"
        strokeWidth="1.5"
      />
      {/* Isometric block base (deepslate) */}
      <path
        d="M16 7L24 11.5V20.5L16 25L8 20.5V11.5L16 7Z"
        fill="#19212B"
        stroke="#2F3B4A"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      {/* Grass / Emerald top face */}
      <path
        d="M16 7L24 11.5L16 16L8 11.5L16 7Z"
        fill="#10B981"
        fillOpacity="0.22"
        stroke="#10B981"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      {/* Restrained pixel-grid emerald core */}
      <rect x="14.5" y="13.5" width="3" height="3" fill="#34D399" />
      <path
        d="M16 16V25M8 11.5L16 16L24 11.5"
        stroke="#10B981"
        strokeOpacity="0.65"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
