import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Design round 4 foundations (docs/roadmap/DESIGN_ROUND_4.md):
 * tokens.css is the single dark-only source of values, text colours hold the
 * owner's contrast floor, nothing renders under 14px, the fonts are
 * self-hosted, and no component CSS carries a raw colour.
 */

const ROOT = process.cwd();
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const tokensCss = read('src/design-system/tokens.css');

function token(name: string): string {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(tokensCss);
  if (match === null) throw new Error(`token ${name} is not defined`);
  return match[1]!.trim();
}

const hex = (value: string): [number, number, number] => {
  const match = /^#([0-9a-f]{6})$/i.exec(value);
  if (match === null) throw new Error(`not a #rrggbb colour: ${value}`);
  const n = Number.parseInt(match[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const channel = (c: number): number => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: [number, number, number]): number =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(hex(a)), luminance(hex(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

describe('tokens.css is dark only', () => {
  it('declares color-scheme dark and has no light theme, OS-preference or data-theme branch', () => {
    expect(tokensCss).toContain('color-scheme: dark;');
    expect(tokensCss).not.toMatch(/prefers-color-scheme/);
    expect(tokensCss).not.toMatch(/data-theme/);
    expect(tokensCss).not.toMatch(/color-scheme:\s*light/);
  });

  it('uses the 2026-11-18 audit surface and border values with the round 4 accent', () => {
    expect(token('--c-page')).toBe('#12171b');
    expect(token('--c-surface-inset')).toBe('#0f1417');
    expect(token('--c-surface')).toBe('#171e23');
    expect(token('--c-surface-raised')).toBe('#1d252b');
    expect(token('--c-surface-hover')).toBe('#232d34');
    expect(token('--c-border')).toBe('#38444d');
    expect(token('--c-border-strong')).toBe('#6c7a83');
    expect(token('--c-accent-mint')).toBe('#3ef0c4');
    expect(token('--c-on-accent')).toBe('#0b0c0e');
    expect(token('--c-on-negative')).toBe('#0b0c0e');
    expect(token('--c-surface-selected')).toBe('var(--c-accent-soft)');
    expect(token('--c-focus')).toBe('#b9ddf5');
    expect(token('--c-accent-line')).toBe('rgb(62 240 196 / 0.45)');
  });

  it('keeps the five category colours in fixed order, with Other and the meter as marks', () => {
    expect([1, 2, 3, 4, 5].map((n) => token(`--c-series-${n}`))).toEqual(['#f7ebd2', '#a8d9f4', '#d0c3ff', '#91e7c1', '#9db07a']);
    expect(token('--c-series-other')).toBe('#66708a');
    expect(token('--c-meter')).toBe('#8e9bb8');
  });
});

describe('accent options (the person chooses; mint is the default)', () => {
  const blockFor = (key: string): string => {
    const match = new RegExp(`:root\\[data-accent='${key}'\\]\\s*\\{([^}]*)\\}`).exec(tokensCss);
    if (match === null) throw new Error(`no :root[data-accent='${key}'] block`);
    return match[1]!;
  };
  const OPTIONS = [
    { key: 'sky', hex: '#5ccbff', soft: 'rgb(92 203 255 / 0.14)', line: 'rgb(92 203 255 / 0.45)' },
    { key: 'iris', hex: '#a99bff', soft: 'rgb(169 155 255 / 0.16)', line: 'rgb(169 155 255 / 0.45)' },
    { key: 'rose', hex: '#ff8ad0', soft: 'rgb(255 138 208 / 0.14)', line: 'rgb(255 138 208 / 0.45)' },
    { key: 'lime', hex: '#c6f36b', soft: 'rgb(198 243 107 / 0.14)', line: 'rgb(198 243 107 / 0.45)' },
    { key: 'brass', hex: '#f5d389', soft: 'rgb(245 211 137 / 0.14)', line: 'rgb(245 211 137 / 0.45)' },
  ] as const;

  it('keeps every option as a named token, with mint as the :root default', () => {
    expect(token('--c-accent-mint')).toBe('#3ef0c4');
    expect(token('--c-accent')).toBe('var(--c-accent-mint)');
    for (const option of OPTIONS) expect(token(`--c-accent-${option.key}`)).toBe(option.hex);
  });

  it.each(OPTIONS)('data-accent=$key sets the accent, its soft fill and its outline', (option) => {
    const block = blockFor(option.key);
    expect(block).toContain(`--c-accent: var(--c-accent-${option.key});`);
    expect(block).toContain(`--c-accent-soft: ${option.soft};`);
    expect(block).toContain(`--c-accent-line: ${option.line};`);
  });

  it('is readable as text on a panel and on its own soft fill (AA) and carries dark text on the fill', () => {
    for (const hexValue of ['#3ef0c4', ...OPTIONS.map((o) => o.hex)]) {
      expect(contrast(hexValue, token('--c-surface'))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token('--c-on-accent'), hexValue)).toBeGreaterThanOrEqual(8);
    }
  });
});

describe('contrast for low vision (owner requirement: 8:1 for text)', () => {
  const surface = token('--c-surface');
  const page = token('--c-page');
  const raised = token('--c-surface-raised');

  it.each(['--c-text', '--c-text-muted', '--c-text-faint'])('%s is at least 8:1 on the raised surface', (name) => {
    expect(contrast(token(name), raised)).toBeGreaterThanOrEqual(8);
  });

  it.each(['--c-text', '--c-text-muted', '--c-text-faint', '--c-accent-mint', '--c-positive', '--c-attention', '--c-info'])(
    '%s is at least 8:1 on a panel and on the page',
    (name) => {
      expect(contrast(token(name), surface)).toBeGreaterThanOrEqual(8);
      expect(contrast(token(name), page)).toBeGreaterThanOrEqual(8);
    },
  );

  it('dark text on every accent fill is at least 8:1', () => {
    // The five accent options from the brief (the choice itself arrives with the accent preference).
    for (const accent of ['#3ef0c4', '#5ccbff', '#a99bff', '#ff8ad0', '#c6f36b', '#f5d389']) {
      expect(contrast(token('--c-on-accent'), accent)).toBeGreaterThanOrEqual(8);
    }
  });

  it('--c-negative now meets 8:1 too (the audit palette lightened it)', () => {
    expect(contrast(token('--c-negative'), surface)).toBeGreaterThanOrEqual(8);
    expect(contrast(token('--c-negative'), page)).toBeGreaterThanOrEqual(8);
    expect(contrast(token('--c-negative'), raised)).toBeGreaterThanOrEqual(8);
  });

  it('the focus ring is at least 3:1 against every surface', () => {
    for (const bg of [page, surface, raised]) expect(contrast(token('--c-focus'), bg)).toBeGreaterThanOrEqual(3);
  });

  it('the strong border (control edge) is at least 3:1 against a panel', () => {
    expect(contrast(token('--c-border-strong'), surface)).toBeGreaterThanOrEqual(3);
  });

  it('marks (series, meter, strong border) are at least 3:1 against a panel, except borders', () => {
    for (const name of ['--c-series-1', '--c-series-2', '--c-series-3', '--c-series-4', '--c-series-5', '--c-series-other', '--c-meter']) {
      expect(contrast(token(name), surface), name).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('type and shape scale', () => {
  const px = (name: string): number => Number.parseFloat(token(name));

  it('has a 17px base and nothing under 14px', () => {
    // Sizes are the Medium values multiplied by --font-scale (see the text size scale tests below).
    const medium = (name: string): number => Number.parseFloat(/calc\((\d+(?:\.\d+)?)px/.exec(token(name))![1]!);
    expect(['--font-size-xs', '--font-size-sm', '--font-size-md', '--font-size-lg'].map(medium)).toEqual([14, 15, 17, 19]);
    expect(['--font-size-section', '--font-size-figure', '--font-size-title', '--font-size-xl'].map(medium)).toEqual([25, 32, 36, 52]);
  });

  it('has no hard-coded font size under 14px in any stylesheet', () => {
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) { if (path !== 'src/spike') walk(path); continue; }
        if (!entry.name.endsWith('.css')) continue;
        for (const match of read(path).matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
          if (Number.parseFloat(match[1]!) < 14) offenders.push(`${path}: ${match[0]}`);
        }
      }
    };
    walk('src');
    expect(offenders).toEqual([]);
  });

  it('uses the 8 / 10 / 14 radii, 52 / 64 rows and a 48px touch target on phones', () => {
    expect([px('--radius-sm'), px('--radius-md'), px('--radius-lg')]).toEqual([8, 10, 14]);
    expect([px('--row-height'), px('--row-height-relaxed')]).toEqual([52, 64]);
    expect(token('--tap-target')).toBe('44px');
    expect(tokensCss).toMatch(/@media \(max-width: 767px\) \{\s*:root \{\s*--tap-target: 48px;/);
  });

  it('puts Plus Jakarta Sans on the UI, titles and lead figures', () => {
    expect(token('--font-ui')).toBe('"Plus Jakarta Sans", system-ui, sans-serif');
    expect(token('--font-display')).toBe(token('--font-ui'));
  });
});

describe('text size scale (Settings › Appearance › Text size)', () => {
  const SCALES = { s: 0.88, m: 1, l: 1.12, xl: 1.24 } as const;
  const sizeTokens = ['--font-size-xs', '--font-size-sm', '--font-size-md', '--font-size-lg', '--font-size-section', '--font-size-figure', '--font-size-title', '--font-size-xl'];

  /** Resolve `max(14px, calc(Npx * var(--font-scale)))` at a scale, the way a browser would. */
  const sizeAt = (name: string, scale: number): number => {
    const match = /^max\(14px, calc\((\d+(?:\.\d+)?)px \* var\(--font-scale\)\)\)$/.exec(token(name));
    if (match === null) throw new Error(`${name} is not a scaled size: ${token(name)}`);
    return Math.max(14, Number.parseFloat(match[1]!) * scale);
  };

  it('has one --font-scale per size, 1 by default, and every size token multiplies it', () => {
    expect(token('--font-scale')).toBe('1');
    for (const [key, scale] of Object.entries(SCALES)) {
      if (key === 'm') continue;
      const match = new RegExp(`:root\\[data-text-size='${key}'\\]\\s*\\{\\s*--font-scale:\\s*([0-9.]+);\\s*\\}`).exec(tokensCss);
      expect(match, `data-text-size=${key}`).not.toBeNull();
      expect(Number.parseFloat(match![1]!)).toBe(scale);
    }
    for (const name of sizeTokens) expect(() => sizeAt(name, 1), name).not.toThrow();
  });

  it('gives a 15 / 17 / 19 / 21px body at Small / Medium / Large / Extra large', () => {
    expect(Object.values(SCALES).map((scale) => Math.round(sizeAt('--font-size-md', scale)))).toEqual([15, 17, 19, 21]);
    expect(sizeAt('--font-size-xl', 1)).toBe(52);
    expect(sizeAt('--font-size-title', 1)).toBe(36);
  });

  it('never renders anything under 14px, even at Small', () => {
    for (const scale of Object.values(SCALES)) {
      for (const name of sizeTokens) expect(sizeAt(name, scale), `${name} at ${scale}`).toBeGreaterThanOrEqual(14);
    }
  });

  it('does not scale spacing, radii or touch targets', () => {
    for (const name of ['--space-4', '--radius-md', '--tap-target', '--row-height']) expect(token(name)).not.toContain('--font-scale');
  });

  it('sets the body size from the scaled body token', () => {
    expect(read('src/design-system/global.css')).toMatch(/body \{[^}]*font-size: var\(--font-size-md\);/s);
  });
});

describe('self-hosted fonts', () => {
  const fontsCss = read('src/design-system/fonts.css');
  const files = [...fontsCss.matchAll(/url\('(\/fonts\/[^']+)'\)/g)].map((m) => m[1]!);

  it('declares Plus Jakarta Sans 400-700 (and no Sora) from local woff2 files with font-display: swap', () => {
    expect(files.filter((file) => file.includes('plus-jakarta-sans')).length).toBe(2);
    expect(fontsCss).toMatch(/font-family: 'Plus Jakarta Sans';[^}]*font-weight: 400 700;[^}]*font-display: swap;/s);
    expect(fontsCss).not.toMatch(/Sora/);
    expect(fontsCss).not.toMatch(/https?:\/\//);
  });

  it('declares Inter (the Meridian design system face) from local woff2 files with font-display: swap', () => {
    expect(files.filter((file) => file.includes('inter-')).length).toBe(2);
    expect(fontsCss).toMatch(/font-family: 'Inter';[^}]*font-display: swap;/s);
  });

  it('ships every referenced file, with its licence, and precaches them for offline use', () => {
    const plugin = read('src/pwa/vite-plugin.ts');
    for (const file of files) {
      expect(existsSync(join(ROOT, 'public', file)), file).toBe(true);
      expect(plugin, file).toContain(`'${file}'`);
    }
    for (const licence of ['OFL-plus-jakarta-sans.txt', 'OFL-inter.txt']) {
      expect(existsSync(join(ROOT, 'public/fonts', licence)), licence).toBe(true);
      expect(plugin).toContain(`'/fonts/${licence}'`);
    }
  });

  it('adds no network host: the CSP only allows fonts from this origin', () => {
    expect(read('src/security/headers.ts')).toContain(`"font-src 'self'"`);
    expect(read('index.html')).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });
});

describe('no raw colours outside tokens.css', () => {
  it('has no hex colour in any component or page stylesheet or TSX (the QR code and the spike harness aside)', () => {
    const offenders: string[] = [];
    const allowed = new Set(['src/app/sync/QrCode.tsx', 'src/spike/harness.css', 'src/design-system/tokens.css']);
    const walk = (dir: string): void => {
      for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) { if (path !== 'src/test') walk(path); continue; }
        if (!/\.(css|tsx)$/.test(entry.name) || allowed.has(path)) continue;
        if (/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/.test(read(path))) offenders.push(path);
      }
    };
    walk('src');
    expect(offenders).toEqual([]);
  });
});
