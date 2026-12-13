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
      <rect
        x="2"
        y="2"
        width="28"
        height="28"
        rx="6"
        fill="#131926"
        stroke="#2B374E"
        strokeWidth="1.5"
      />
      <path
        d="M16 7L24 11.5V20.5L16 25L8 20.5V11.5L16 7Z"
        fill="#1E293B"
        stroke="#3B82F6"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M16 7V16M16 16L24 11.5M16 16L8 11.5M16 16V25"
        stroke="#60A5FA"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
