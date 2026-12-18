import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { settled, waitForReadyState } from './helpers';

/**
 * Design-system foundation / Application-shell browser verification.
 * Runs against the PRODUCTION build (vite preview), alongside the OPFS
 * persistence-durability spec (which is untouched and must stay green).
 */

async function gotoShell(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('main')).toBeVisible({ timeout: 30_000 });
}

test('app loads with the shell: primary nav, the floating Assistant, and heading', async ({ page }) => {
  await gotoShell(page);
  await expect(page).toHaveTitle('Meridian');
  // Desktop sidebar navigation with the primary sections.
  const sidebar = page.getByRole('complementary', { name: 'Primary' });
  await expect(sidebar).toBeVisible();
  for (const label of ['Overview', 'Transactions', 'Budget', 'Goals', 'Plan']) {
    await expect(sidebar.getByRole('link', { name: label })).toBeVisible();
  }
  // Design round 4: no figure rail above the page; the assistant is a floating link.
  await expect(page.getByRole('group', { name: 'Key figures', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Assistant', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Assistant', exact: true })).toHaveCount(0);
  // Exactly one level-1 heading per page.
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
});

test('primary navigation deep-links to each section', async ({ page }) => {
  await gotoShell(page);
  const sidebar = page.getByLabel('Primary');
  await sidebar.getByRole('link', { name: 'Transactions' }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();

  await sidebar.getByRole('link', { name: 'Budget' }).click();
    await expect(page).toHaveURL(/\/budget$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Budget' })).toBeVisible();
    // Month-addressable budget page: navigation controls and a month label.
    await expect(page.getByRole('button', { name: 'Previous month' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next month' })).toBeVisible();
  });

test('keyboard navigation reaches the skip link and main content', async ({ page }) => {
  await gotoShell(page);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: /skip to content/i })).toBeFocused();
  // Tab again → the skip link target chain continues into the sidebar nav.
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => document.activeElement?.tagName ?? '');
  expect(['A', 'BUTTON']).toContain(focused);
});

test('design-system preview page renders the full system', async ({ page }) => {
  await gotoShell(page, '/design-system');
  await expect(page.getByRole('heading', { name: /design system/i, level: 1 })).toBeVisible();
  for (const section of ['Typography', 'Color', 'Buttons', 'Financial values', 'Inputs', 'Table treatment', 'States']) {
    await expect(page.getByRole('heading', { name: section, exact: false })).toBeVisible();
  }
  // Sample data is clearly labeled — no fake dashboard.
  await expect(page.getByText(/sample data/i)).toBeVisible();
  await expect(page.getByText(/not production ui/i)).toBeVisible();
});

test('mobile viewport renders bottom tab bar without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoShell(page);
  const tabbar = page.getByRole('navigation', { name: 'Primary navigation' }).last();
  await expect(tabbar).toBeVisible();
  // The desktop sidebar must be hidden on mobile.
  await expect(page.getByRole('complementary', { name: 'Primary' })).toBeHidden();
  // No catastrophic horizontal overflow.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(2);
});

test('every page eases in; the Android app also blocks page text selection', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const styles = () => page.evaluate(() => ({
    body: getComputedStyle(document.body).userSelect,
    tap: getComputedStyle(document.body).getPropertyValue('-webkit-tap-highlight-color'),
    main: getComputedStyle(document.querySelector('main')!).animationName,
  }));
  await gotoShell(page);
  expect(await styles()).toMatchObject({ body: 'auto', main: 'meridian-page-in' });

  // main.tsx sets this flag when Capacitor reports the native app.
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.dataset.native = ''; }));
  await gotoShell(page, '/transactions');
  await waitForReadyState(page);
  // Firefox has no -webkit-tap-highlight-color (the Android app runs in a Chromium WebView).
  const tap = browserName === 'firefox' ? '' : 'rgba(0, 0, 0, 0)';
  expect(await styles()).toEqual({ body: 'none', tap, main: 'meridian-page-in' });
  // Fields stay selectable so text can still be edited, copied and pasted.
  expect(await page.evaluate(() => ['input', 'textarea'].map((tag) => {
    const field = document.querySelector('main')!.appendChild(document.createElement(tag));
    const value = getComputedStyle(field).userSelect;
    field.remove();
    return value;
  }))).toEqual(['text', 'text']);
  // Moving to another tab remounts <main>, so the new page eases in too. (Home is left out: its cards rise one by one instead.)
  await page.getByRole('navigation', { name: 'Primary navigation' }).last().getByRole('link', { name: 'Ask' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect((await styles()).main).toBe('meridian-page-in');
});

test.describe('reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('skeletons do not shimmer and pages fade in', async ({ page }) => {
    await gotoShell(page);
    const names = () => page.evaluate(() => {
      const skeleton = document.body.appendChild(document.createElement('span'));
      skeleton.className = 'meridian-skeleton';
      // The shimmer is the highlight on ::after.
      const name = getComputedStyle(skeleton, '::after').animationName;
      skeleton.remove();
      return { skeleton: name, main: getComputedStyle(document.querySelector('main')!).animationName };
    });
    expect(await names()).toEqual({ skeleton: 'none', main: 'meridian-fade' });
    // Without the preference the same skeleton shimmers, so the check above is not vacuous.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    expect(await names()).toEqual({ skeleton: 'meridian-shimmer', main: 'meridian-page-in' });
    // The loading screen's shape stays still either way: it is up while the database opens.
    const shapeSkeleton = await page.evaluate(() => {
      const shape = document.body.appendChild(document.createElement('div'));
      shape.className = 'meridian-loading-shape';
      const skeleton = shape.appendChild(document.createElement('span'));
      skeleton.className = 'meridian-skeleton';
      const name = getComputedStyle(skeleton, '::after').animationName;
      shape.remove();
      return name;
    });
    expect(shapeSkeleton).toBe('none');
  });
});

for (const width of [375, 768, 1024, 1440]) {
  test(`shell navigation, gutters, overflow and axe on every destination at ${width}px`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/transactions', '/budget', '/goals', '/plan', '/reports', '/investments', '/assistant', '/settings']) {
      await page.goto(`${path}?seed=portfolio&month=2026-09`);
      await waitForReadyState(page);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const sidebar = page.locator('.meridian-sidebar');
      const fab = page.getByRole('link', { name: 'Assistant', exact: true });
      await expect(page.getByRole('group', { name: 'Key figures', exact: true })).toHaveCount(0);
      if (width < 768) {
        await expect(sidebar).toBeHidden();
        await expect(page.locator('.meridian-tabbar')).toBeVisible();
        await expect(page.locator('.meridian-tabbar').getByRole('link', { name: 'More', exact: true })).toHaveAttribute('href', '/more');
        // The phone has its Ask tab and no top chrome: the page title is first.
        await expect(fab).toHaveCount(0);
        await expect(page.locator('header')).toHaveCount(0);
      } else {
        await expect(sidebar).toBeVisible();
        await expect(page.locator('.meridian-tabbar')).toHaveCount(0);
        if (path === '/assistant') {
          await expect(fab).toHaveCount(0);
        } else {
          // 56px, 24px in from the bottom right corner.
          const box = (await fab.boundingBox())!;
          const viewport = page.viewportSize()!;
          expect(box.width, `${path}: assistant size`).toBe(56);
          expect(box.height, `${path}: assistant size`).toBe(56);
          expect(Math.round(viewport.width - box.x - box.width), `${path}: assistant right inset`).toBe(24);
          expect(Math.round(viewport.height - box.y - box.height), `${path}: assistant bottom inset`).toBe(24);
          // At the very end of the page, the last content clears the button.
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          const lastBottom = await page.locator('#main-content').evaluate((main) => {
            const all = [...main.querySelectorAll('*')].map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0 && r.width > 0);
            return Math.max(...all.map((r) => r.bottom));
          });
          expect(lastBottom, `${path}: end of page under the assistant`).toBeLessThanOrEqual(box.y);
          await page.evaluate(() => window.scrollTo(0, 0));
        }
        for (const label of ['Overview', 'Transactions', 'Budget', 'Goals', 'Plan', 'Reports', 'Investments', 'Money owed', 'Settings']) {
          await expect(sidebar.getByRole('link', { name: label, exact: true })).toBeVisible();
        }
        const label = sidebar.locator('.meridian-nav__label').first();
        // The tablet rail keeps its route names under the icons (audit A09); only the collapse button is gone.
        await expect(label).toBeVisible();
        if (width === 768) await expect(sidebar.getByRole('button')).toBeHidden();
      }
      // Phone Home and Ask have the board's own top rows in place of the page header.
      const edgeBox = (await page.locator('.meridian-page-header, .m-home__top, .ask-phone__header').first().boundingBox())!;
      const mainBox = (await page.locator('.meridian-main').boundingBox())!;
      expect(edgeBox.x - mainBox.x, `${path}: left gutter`).toBeGreaterThanOrEqual(16);
      expect(mainBox.x + mainBox.width - edgeBox.x - edgeBox.width, `${path}: right gutter`).toBeGreaterThanOrEqual(16);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${path}: page overflow`).toBeLessThanOrEqual(0);
      await settled(page);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })), `${path}: axe`).toEqual([]);
    }
    await page.screenshot({ path: test.info().outputPath(`shell-${width}.png`) });
  });
}

test('tablet keyboard order and route focus survive resizing through phone and desktop widths', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/plan');
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Tab');
  const sidebar = page.locator('.meridian-sidebar');
  for (const label of ['Overview', 'Transactions', 'Budget', 'Goals', 'Plan', 'Reports', 'Investments', 'Money owed', 'Settings']) {
    await expect(sidebar.getByRole('link', { name: label, exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
  }
  // The floating Assistant comes after the page content: last in the tab order.
  await page.getByRole('link', { name: 'Assistant', exact: true }).focus();
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => document.querySelector('main')!.contains(document.activeElement) || document.activeElement?.id === 'main-content')).toBe(true);
  await sidebar.getByRole('link', { name: 'Transactions', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.locator('#main-content')).toBeFocused();
  await page.setViewportSize({ width: 767, height: 900 });
  await expect(page.locator('.meridian-tabbar')).toBeVisible();
  await page.setViewportSize({ width: 1023, height: 900 });
  await expect(sidebar).toBeVisible();
  await expect(sidebar.locator('.meridian-nav__label').first()).toBeVisible();
  await expect(sidebar.getByRole('button')).toBeHidden();
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(sidebar.locator('.meridian-nav__label').first()).toBeVisible();
  await expect(page.locator('#main-content')).toBeFocused();
});

test.describe('a phone sheet eases in (#137)', () => {
  // More is a page now (approved board), so this opens the month sheet on Budget,
  // and reads the sheet and backdrop at fixed points in their animations.
  async function openMoreAndSample(page: Page, times: number[]) {
    await page.setViewportSize({ width: 375, height: 812 });
    // Freeze each animation as it starts, so a slow runner cannot let it finish before it is read.
    await page.addInitScript(() => document.addEventListener('animationstart', (event) => {
      if (event.target instanceof Element && event.target.matches('.meridian-drawer, .meridian-drawer-overlay')) {
        event.target.getAnimations().forEach((animation) => animation.pause());
      }
    }, { capture: true }));
    await gotoShell(page, '/budget');
    await page.getByRole('main').getByRole('button', { name: /^Choose month, / }).click();
    await expect(page.getByRole('dialog', { name: 'Choose a month' })).toBeAttached();
    return page.evaluate((points) => {
      const sheet = document.querySelector<HTMLElement>('.meridian-drawer')!;
      const backdrop = document.querySelector<HTMLElement>('.meridian-drawer-overlay')!;
      const animations = [...sheet.getAnimations(), ...backdrop.getAnimations()].filter((animation) => animation instanceof CSSAnimation);
      animations.forEach((animation) => animation.pause());
      return {
        names: [getComputedStyle(sheet).animationName, getComputedStyle(backdrop).animationName],
        durations: [getComputedStyle(sheet).animationDuration, getComputedStyle(backdrop).animationDuration],
        samples: points.map((time) => {
          animations.forEach((animation) => { animation.currentTime = time; });
          return {
            shown: 1 - new DOMMatrix(getComputedStyle(sheet).transform).m42 / sheet.offsetHeight,
            sheet: Number(getComputedStyle(sheet).opacity),
            backdrop: Number(getComputedStyle(backdrop).opacity),
          };
        }),
      };
    }, times);
  }

  // The production minifier once rewrote the nameless `animation:` shorthand to `animation: none`,
  // so in the built app both had no duration and appeared at once. These run on that build.
  test('slides up while the backdrop fades in', async ({ page }) => {
    const { names, durations, samples } = await openMoreAndSample(page, [40, 319]);
    expect(names).toEqual(['meridian-drawer-in', 'meridian-fade-in']);
    // The Meridian design system: the sheet takes 320ms on the sheet curve, the scrim 240ms (DESIGN.md, Motion).
    expect(durations).toEqual(['0.32s', '0.24s']);
    expect(samples[0]!.shown).toBeGreaterThan(0.1);
    expect(samples[0]!.shown).toBeLessThan(0.9);
    expect(samples[0]!.backdrop).toBeGreaterThan(0.1);
    expect(samples[0]!.backdrop).toBeLessThan(0.9);
    expect(samples[1]!.shown).toBeGreaterThan(0.99);
    expect(samples[1]!.backdrop).toBeGreaterThan(0.99);
  });

  test.describe('with reduced motion', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } });

    test('appears in place without sliding, in effectively no time (the design system turns motion off)', async ({ page }) => {
      const { names, durations, samples } = await openMoreAndSample(page, [40]);
      expect(names).toEqual(['meridian-fade-in', 'meridian-fade-in']);
      expect(durations).toEqual(['0.001s', '0.001s']);
      expect(samples[0]!.shown).toBe(1);
    });
  });
});
