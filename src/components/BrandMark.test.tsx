import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BRAND_LOGO_SRC,
  BRAND_NAME,
  BRAND_SYMBOL_SRC,
  BrandMark,
} from './BrandMark';
import { DesktopSidebar } from './DesktopSidebar';
import { DesktopHeader } from './DesktopHeader';
import { getSectionById } from '../lib/navigation';

test('BrandMark renders official full horizontal logo without placeholder cube', () => {
  const html = renderToStaticMarkup(
    React.createElement(BrandMark, { variant: 'full', size: 'md' }),
  );
  assert.match(html, new RegExp(`src="${BRAND_LOGO_SRC}"`));
  assert.match(html, new RegExp(`alt="${BRAND_NAME}"`));
  assert.match(html, /data-variant="full"/);
  assert.match(html, /object-contain/);
  assert.match(html, /bg-\[#E6E8EB\]/);
  assert.doesNotMatch(html, /<svg\b/i);
  assert.doesNotMatch(html, /Isometric Minecraft block/i);
});

test('BrandMark renders official standalone S symbol in compact mode', () => {
  const html = renderToStaticMarkup(
    React.createElement(BrandMark, { variant: 'symbol', size: 'sm' }),
  );
  assert.match(html, new RegExp(`src="${BRAND_SYMBOL_SRC}"`));
  assert.match(html, /alt="SHADOW MC HOST symbol"/);
  assert.match(html, /data-variant="symbol"/);
  assert.doesNotMatch(html, /<svg\b/i);
});

test('BrandMark decorative mode omits redundant alt text and marks aria-hidden', () => {
  const html = renderToStaticMarkup(
    React.createElement(BrandMark, {
      variant: 'symbol',
      size: 'xs',
      decorative: true,
    }),
  );
  assert.match(html, /alt=""/);
  assert.match(html, /aria-hidden="true"/);
});

test('BrandMark renders graceful textual SHADOW MC HOST fallback on load error', () => {
  const fullFallback = renderToStaticMarkup(
    React.createElement(BrandMark, { variant: 'full', initialFailed: true }),
  );
  assert.match(fullFallback, /data-testid="brand-mark-fallback"/);
  assert.match(fullFallback, /SHADOW MC HOST/);
  assert.doesNotMatch(fullFallback, /<svg\b/i);
  assert.doesNotMatch(fullFallback, /<img\b/i);

  const symFallback = renderToStaticMarkup(
    React.createElement(BrandMark, { variant: 'symbol', initialFailed: true }),
  );
  assert.match(symFallback, /data-testid="brand-mark-fallback"/);
  assert.match(symFallback, /SMH/);
  assert.doesNotMatch(symFallback, /<svg\b/i);
});

test('DesktopSidebar uses full logo when expanded and standalone S symbol when collapsed', () => {
  const expanded = renderToStaticMarkup(
    React.createElement(DesktopSidebar, {
      activeSectionId: 'dashboard',
      onSelectSection: () => {},
      collapsed: false,
      onToggleCollapse: () => {},
      mobileOpen: false,
      onCloseMobile: () => {},
    }),
  );
  assert.match(expanded, /data-variant="full"/);
  assert.match(expanded, new RegExp(`src="${BRAND_LOGO_SRC}"`));

  const collapsed = renderToStaticMarkup(
    React.createElement(DesktopSidebar, {
      activeSectionId: 'dashboard',
      onSelectSection: () => {},
      collapsed: true,
      onToggleCollapse: () => {},
      mobileOpen: false,
      onCloseMobile: () => {},
    }),
  );
  assert.match(collapsed, /data-variant="symbol"/);
  assert.match(collapsed, new RegExp(`src="${BRAND_SYMBOL_SRC}"`));
});

test('DesktopHeader renders compact official S symbol alongside full SHADOW MC HOST name', () => {
  const html = renderToStaticMarkup(
    React.createElement(DesktopHeader, {
      activeSection: getSectionById('dashboard'),
      bridgeState: {
        mode: 'browser-preview',
        connected: false,
        loading: false,
        checkedAt: null,
        info: null,
        error: null,
      },
      onRefreshBridge: () => {},
      onOpenMobileMenu: () => {},
    }),
  );
  assert.match(html, new RegExp(`src="${BRAND_SYMBOL_SRC}"`));
  assert.match(html, /SHADOW MC HOST/);
});

test('public/brand SVGs exist, are genuine vectors with viewBox, and contain no embedded rasters', () => {
  for (const rel of [BRAND_LOGO_SRC, BRAND_SYMBOL_SRC]) {
    const filePath = path.resolve(process.cwd(), 'public', rel.slice(1));
    assert.ok(fs.existsSync(filePath), `Missing public brand asset: ${filePath}`);
    const content = fs.readFileSync(filePath, 'utf-8');
    assert.match(content, /<svg\b[^>]*viewBox="[^"]+"/);
    assert.match(content, /<path\b/);
    assert.doesNotMatch(content, /<image\b/i);
    assert.doesNotMatch(content, /data:image\//i);
    assert.doesNotMatch(content, /(?:href|xlink:href|src)\s*=\s*["']https?:\/\//i);
    assert.doesNotMatch(content, /url\(\s*["']?https?:\/\//i);
  }
});

test('no obsolete isometric cube placeholder remains in BrandMark or frontend brand locations', () => {
  const brandMarkSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/BrandMark.tsx'),
    'utf-8',
  );
  assert.doesNotMatch(brandMarkSrc, /Isometric Minecraft block/i);
  assert.doesNotMatch(brandMarkSrc, /<svg\b/i);
});
