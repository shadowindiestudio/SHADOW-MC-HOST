import React from 'react';

interface BrandMarkProps {
  className?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ className = 'w-6 h-6' }) => {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Sharp graphite frame */}
      <rect
        x="2"
        y="2"
        width="28"
        height="28"
        rx="3"
        fill="#171A1E"
        stroke="#30363D"
        strokeWidth="1.5"
      />
      {/* Isometric Minecraft block outline in neutral steel */}
      <path
        d="M16 7.5L23.5 11.75V20.25L16 24.5L8.5 20.25V11.75L16 7.5Z"
        fill="#1C2025"
        stroke="#707984"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      {/* Top face subtle steel highlight */}
      <path
        d="M16 7.5L23.5 11.75L16 16L8.5 11.75L16 7.5Z"
        fill="#2A3038"
        stroke="#9AA3AD"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Center bevel lines & subtle core */}
      <path
        d="M16 16V24.5M8.5 11.75L16 16L23.5 11.75"
        stroke="#707984"
        strokeWidth="1.1"
        strokeLinecap="square"
        strokeLinejoin="round"
      />
      <rect x="14.75" y="10.75" width="2.5" height="2.5" fill="#E6E8EB" />
    </svg>
  );
};
