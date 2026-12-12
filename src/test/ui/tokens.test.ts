import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The Meridian design system foundations (meridian-ds/DESIGN.md):
 * meridian-tokens.css is the single source of values and is imported once at
 * the app root; tokens.css only aliases it. Text colours hold WCAG AA (the
 * owner needs high contrast, so text is never fainter than --m-text-2),
 * nothing renders under 12px, the font is self-hosted, and no component CSS
 * carries a raw colour.
 */

const ROOT = process.cwd();
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const tokensCss = read('src/design-system/tokens.css');
const dsCss = read('meridian-ds/meridian-tokens.css');

function token(name: string, css: string = tokensCss): string {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(css);
  if (match === null) throw new Error(`token ${name} is not defined`);
  return match[1]!.trim();
}
const ds = (name: string): string => token(`--m-${name}`, dsCss);

type Rgba = readonly [number, number, number, number];
/** #rrggbb or rgba(r, g, b, a) to channels. */
function colour(value: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex !== null) {
    const n = Number.parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgba = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\s*\)$/.exec(value);
  if (rgba === null) throw new Error(`not a colour: ${value}`);
  return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), Number(rgba[4])];
}
/** A translucent surface as it looks on the page behind it. */
function over(top: Rgba, under: Rgba): Rgba {
  const blend = (i: 0 | 1 | 2): number => Math.round(top[i] * top[3] + under[i] * (1 - top[3]));
  return [blend(0), blend(1), blend(2), 1];
}
const channel = (c: number): number => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgba): number => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: Rgba, b: Rgba): number => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const page = colour(ds('bg'));
const card = over(colour(ds('surface')), page);
const raised = colour(ds('surface-raised'));

describe('meridian-tokens.css is the one source, imported once at the app root', () => {
  it('is imported in src/app/main.tsx, after the aliases', () => {
    const main = read('src/app/main.tsx');
    expect(main).toContain("import '../../meridian-ds/meridian-tokens.css';");
    expect(main.indexOf('design-system/tokens.css')).toBeLessThan(main.indexOf('meridian-tokens.css'));
  });

  it('is dark only: no light theme, OS-preference or data-theme branch', () => {
    expect(tokensCss).toContain('color-scheme: dark;');
    for (const css of [tokensCss, dsCss]) {
      expect(css).not.toMatch(/prefers-color-scheme/);
      expect(css).not.toMatch(/data-theme/);
      expect(css).not.toMatch(/color-scheme:\s*light/);
    }
  });

  it('aliases every colour, radius and duration to a --m-* token instead of defining its own', () => {
    for (const name of ['--c-page', '--c-surface', '--c-surface-raised', '--c-text', '--c-text-muted', '--c-border', '--c-positive', '--c-negative', '--c-attention', '--c-focus', '--c-meter', '--radius-lg', '--ease-out', '--dur-enter', '--font-ui']) {
      expect(token(name), name).toMatch(/var\(--m-/);
    }
    expect(token('--c-accent')).toBe('var(--c-accent-indigo)');
    expect(token('--c-accent-indigo')).toBe('var(--m-accent)');
  });

  it('paints the glow on the page', () => {
    expect(read('src/design-system/global.css')).toMatch(/body \{[^}]*background: var\(--m-bg-glow\), var\(--m-bg\);/s);
  });
});

describe('accent options (the person chooses; indigo, the design system accent, is the default)', () => {
  const OPTIONS = { mint: '#3ef0c4', sky: '#5ccbff', iris: '#a99bff', rose: '#ff8ad0', lime: '#c6f36b', brass: '#f5d389' } as const;

  it('keeps every option as a named token, each switched on by data-accent', () => {
    for (const [key, hex] of Object.entries(OPTIONS)) {
      expect(token(`--c-accent-${key}`)).toBe(hex);
      expect(tokensCss).toContain(`:root[data-accent='${key}'] { --c-accent: var(--c-accent-${key}); }`);
    }
  });

  it('is readable as text on a card (AA) and carries dark text on its own fill (AA)', () => {
    for (const hexValue of [ds('accent'), ...Object.values(OPTIONS)]) {
      expect(contrast(colour(hexValue), card), hexValue).toBeGreaterThanOrEqual(4.5);
      expect(contrast(page, colour(hexValue)), hexValue).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('contrast (WCAG 2.2 AA; text is never fainter than --m-text-2)', () => {
  it.each(['text', 'text-2', 'text-nav', 'link', 'icon', 'positive', 'negative', 'warning'])('--m-%s is at least 4.5:1 on the page and on a card', (name) => {
    expect(contrast(colour(ds(name)), page)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colour(ds(name)), card)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['text', 'text-2', 'link'])('--m-%s is at least 4.5:1 on the raised surface', (name) => {
    expect(contrast(colour(ds(name)), raised)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps faint text as strong as secondary text', () => {
    expect(token('--c-text-faint')).toBe('var(--m-text-2)');
    expect(token('--c-text-muted')).toBe('var(--m-text-2)');
  });

  it('control boundaries (inputs, outlined buttons, chips) are at least 3:1 against every surface', () => {
    const match = /^color-mix\(in srgb, var\(--m-icon\) (\d+)%, transparent\)$/.exec(token('--c-border-control'));
    expect(match, token('--c-border-control')).not.toBeNull();
    const [r, g, b] = colour(ds('icon'));
    const boundary: Rgba = [r, g, b, Number(match![1]) / 100];
    for (const bg of [page, card, raised]) expect(contrast(over(boundary, bg), bg)).toBeGreaterThanOrEqual(3);
    for (const file of ['src/components/ui/Field.css', 'src/components/ui/Button.css']) {
      expect(read(file), file).toContain('var(--c-border-control)');
    }
  });

  it('the focus ring is at least 3:1 against every surface', () => {
    for (const bg of [page, card, raised]) expect(contrast(colour(ds('link')), bg)).toBeGreaterThanOrEqual(3);
  });

  it('marks (series, chart line) are at least 3:1 against a card', () => {
    for (const name of ['series-1', 'series-2', 'series-3', 'series-4', 'chart-line', 'mint']) {
      expect(contrast(colour(ds(name)), card), name).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('type and shape scale', () => {
  const medium = (name: string): number => Number.parseFloat(/calc\((\d+(?:\.\d+)?)px/.exec(token(name))![1]!);

  it('has a 16px base and nothing under 12px', () => {
    expect(['--font-size-xs', '--font-size-sm', '--font-size-md', '--font-size-lg'].map(medium)).toEqual([12, 14, 16, 18]);
    expect(['--font-size-section', '--font-size-figure', '--font-size-title', '--font-size-xl'].map(medium)).toEqual([17, 28, 24, 36]); // the phone redesign board: 17px sections, 24px titles, 36px display
  });

  it('has no hard-coded font size under 12px in any stylesheet', () => {
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) { if (path !== 'src/spike') walk(path); continue; }
        if (!entry.name.endsWith('.css')) continue;
        for (const match of read(path).matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
          if (Number.parseFloat(match[1]!) < 12) offenders.push(`${path}: ${match[0]}`);
        }
      }
    };
    walk('src');
    expect(offenders).toEqual([]);
  });

  it('uses the design system radii and a 44px touch target (48px on phones)', () => {
    expect(token('--radius-lg')).toBe('var(--m-radius-card)');
    expect(token('--radius-md')).toBe('var(--m-radius-chip)');
    expect([ds('radius-card'), ds('radius-tile'), ds('radius-icon'), ds('radius-nav'), ds('touch')]).toEqual(['16px', '16px', '12px', '0px', '44px']); // board: 16px cards and tiles, 12px icons, a flat full-width tab bar
    expect(token('--tap-target')).toBe('var(--m-touch)');
    expect(tokensCss).toMatch(/@media \(max-width: 767px\) \{\s*:root \{\s*--tap-target: 48px;/);
  });

  it('puts Inter on the UI, titles and lead figures', () => {
    expect(ds('font')).toBe('"Inter", system-ui, sans-serif');
    expect(token('--font-ui')).toBe('var(--m-font)');
    expect(token('--font-display')).toBe('var(--m-font)');
  });
});

describe('text size scale (Settings › Appearance › Text size)', () => {
  const SCALES = { s: 0.88, m: 1, l: 1.12, xl: 1.24 } as const;
  const sizeTokens = ['--font-size-xs', '--font-size-sm', '--font-size-md', '--font-size-lg', '--font-size-section', '--font-size-figure', '--font-size-title', '--font-size-xl'];

  /** Resolve `max(12px, calc(Npx * var(--font-scale)))` at a scale, the way a browser would. */
  const sizeAt = (name: string, scale: number): number => {
    const match = /^max\(12px, calc\((\d+(?:\.\d+)?)px \* var\(--font-scale\)\)\)$/.exec(token(name));
    if (match === null) throw new Error(`${name} is not a scaled size: ${token(name)}`);
    return Math.max(12, Number.parseFloat(match[1]!) * scale);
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

  it('gives a 14 / 16 / 18 / 20px body at Small / Medium / Large / Extra large', () => {
    expect(Object.values(SCALES).map((scale) => Math.round(sizeAt('--font-size-md', scale)))).toEqual([14, 16, 18, 20]);
    expect(sizeAt('--font-size-xl', 1)).toBe(36);
    expect(sizeAt('--font-size-title', 1)).toBe(24);
  });

  it('never renders anything under 12px, even at Small', () => {
    for (const scale of Object.values(SCALES)) {
      for (const name of sizeTokens) expect(sizeAt(name, scale), `${name} at ${scale}`).toBeGreaterThanOrEqual(12);
    }
  });

  it('does not scale spacing, radii or touch targets', () => {
    for (const name of ['--space-4', '--radius-md', '--tap-target', '--row-height']) expect(token(name)).not.toContain('--font-scale');
  });

  it('sets the body size from the scaled body token', () => {
    expect(read('src/design-system/global.css')).toMatch(/body \{[^}]*font-size: var\(--font-size-md\);/s);
    // The quiet currency code (SGD before an amount) stays at 12px or more.
    expect(read('src/design-system/global.css')).toMatch(/\.num__code \{ font-size: max\(12px, 0\.62em\);/);
  });
});

describe('self-hosted fonts', () => {
  const fontsCss = read('src/design-system/fonts.css');
  const files = [...fontsCss.matchAll(/url\('(\/fonts\/[^']+)'\)/g)].map((m) => m[1]!);

  it('declares Inter (the Meridian design system face) from local woff2 files with font-display: swap', () => {
    expect(files.length).toBe(2);
    expect(fontsCss).toMatch(/font-family: 'Inter';[^}]*font-weight: 100 900;[^}]*font-display: swap;/s);
    expect(fontsCss).not.toMatch(/Jakarta|Sora/);
    expect(fontsCss).not.toMatch(/https?:\/\//);
  });

  it('ships every referenced file, with its licence, and precaches them for offline use', () => {
    const plugin = read('src/pwa/vite-plugin.ts');
    for (const file of files) {
      expect(existsSync(join(ROOT, 'public', file)), file).toBe(true);
      expect(plugin, file).toContain(`'${file}'`);
    }
    for (const licence of ['OFL-inter.txt']) {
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
