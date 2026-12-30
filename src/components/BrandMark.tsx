import React, { useState } from 'react';

export const BRAND_NAME = 'SHADOW MC HOST';
export const BRAND_LOGO_SRC = '/brand/shadow-mc-host-logo.svg';
export const BRAND_SYMBOL_SRC = '/brand/shadow-mc-host-symbol.svg';

export type BrandMarkVariant = 'symbol' | 'full';
export type BrandMarkSize = 'xs' | 'sm' | 'md' | 'lg';
export type BrandMarkSurface = 'badge' | 'plain';

export interface BrandMarkProps {
  variant?: BrandMarkVariant;
  size?: BrandMarkSize;
  surface?: BrandMarkSurface;
  alt?: string;
  decorative?: boolean;
  className?: string;
  /** Optional src override used for unit testing or fallback scenarios. */
  srcOverride?: string;
  /** Optional initial fallback state for SSR/test verification. */
  initialFailed?: boolean;
}

const SYMBOL_DIMENSIONS: Record<BrandMarkSize, { width: number; height: number; img: string; badge: string }> = {
  xs: { width: 20, height: 20, img: 'w-4 h-4', badge: 'p-0.5 rounded-[3px]' },
  sm: { width: 24, height: 24, img: 'w-5 h-5', badge: 'p-0.5 rounded-[3px]' },
  md: { width: 32, height: 32, img: 'w-7 h-7', badge: 'p-1 rounded-[4px]' },
  lg: { width: 48, height: 48, img: 'w-10 h-10', badge: 'p-1.5 rounded-[4px]' },
};

const FULL_DIMENSIONS: Record<BrandMarkSize, { width: number; height: number; img: string; badge: string }> = {
  xs: { width: 102, height: 40, img: 'h-5 w-auto', badge: 'px-1.5 py-0.5 rounded-[3px]' },
  sm: { width: 144, height: 56, img: 'h-7 w-auto', badge: 'px-2 py-1 rounded-[4px]' },
  md: { width: 192, height: 75, img: 'h-9 w-auto', badge: 'px-2.5 py-1.5 rounded-[4px]' },
  lg: { width: 256, height: 100, img: 'h-12 w-auto', badge: 'px-3 py-2 rounded-[4px]' },
};

export const BrandMark: React.FC<BrandMarkProps> = ({
  variant = 'symbol',
  size = 'sm',
  surface = 'badge',
  alt,
  decorative = false,
  className = '',
  srcOverride,
  initialFailed = false,
}) => {
  const [failed, setFailed] = useState(initialFailed);

  const isFull = variant === 'full';
  const spec = isFull ? FULL_DIMENSIONS[size] : SYMBOL_DIMENSIONS[size];
  const src = srcOverride ?? (isFull ? BRAND_LOGO_SRC : BRAND_SYMBOL_SRC);
  const resolvedAlt = decorative
    ? ''
    : alt ?? (isFull ? BRAND_NAME : `${BRAND_NAME} symbol`);

  const surfaceClasses =
    surface === 'badge'
      ? `bg-[#E6E8EB] border border-[#30363D] ${spec.badge}`
      : '';

  if (failed) {
    return (
      <span
        data-testid="brand-mark-fallback"
        data-variant={variant}
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : resolvedAlt || BRAND_NAME}
        aria-hidden={decorative ? true : undefined}
        className={`inline-flex items-center justify-center shrink-0 font-semibold tracking-[0.03em] whitespace-nowrap select-none ${
          surface === 'badge'
            ? 'bg-[#22272D] border border-[#30363D] text-[#E6E8EB] rounded-[3px] px-2 py-1'
            : 'text-[#E6E8EB]'
        } ${isFull ? 'text-[11px]' : 'text-[10px]'} ${className}`}
      >
        {isFull ? BRAND_NAME : 'SMH'}
      </span>
    );
  }

  return (
    <span
      data-testid="brand-mark"
      data-variant={variant}
      data-surface={surface}
      className={`inline-flex items-center justify-center shrink-0 leading-none ${surfaceClasses} ${className}`}
    >
      <img
        src={src}
        alt={resolvedAlt}
        aria-hidden={decorative ? true : undefined}
        width={spec.width}
        height={spec.height}
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
        className={`${spec.img} max-w-full object-contain block select-none`}
      />
    </span>
  );
};
