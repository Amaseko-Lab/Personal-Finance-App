const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const routes = ['/', '/transactions', '/add', '/budget', '/goals', '/plan', '/net-worth', '/reports', '/investments', '/assistant', '/settings', ...['accounts','categories','rules','data','sync','ai-providers','appearance'].map(section => `/settings/${section}`), '/design-system'];
const sizes = [['phone', 375, 812], ['tablet', 768, 1024], ['desktop', 1440, 1000]];
const evidence = [];
const directory = __dirname;

async function audit(browser, origin, build) {
  await Promise.all(sizes.map(async ([size, width, height]) => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: size !== 'desktop' });
    const page = await context.newPage();
    const open = async (route, initial = false) => {
      const query = initial && build === 'local' ? '?seed=portfolio&month=2026-09' : build === 'local' && ['/','/budget','/goals','/reports'].includes(route) ? '?month=2026-09' : '';
      const response = await page.goto(origin + route + query, { waitUntil: 'domcontentloaded', timeout: 18000 });
      await page.locator('main h1').first().waitFor({ timeout: 9000 });
      await page.waitForFunction(() => !/^(Loading|Opening)/i.test(document.querySelector('main h1')?.textContent ?? ''), { timeout: 9000 });
      await page.waitForFunction(() => !/\bLoading…/.test(document.querySelector('main')?.innerText ?? ''), { timeout: 6000 }).catch(() => undefined);
      await page.evaluate(() => document.fonts.ready);
      return response;
    };
    const capture = async (name, route, response) => {
      const file = `${build}/${size}/${name}.png`;
      const dest = path.join(directory, file);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      await page.screenshot({ path: dest, animations: 'disabled', timeout: 10000 });
      const metrics = await page.evaluate((captureRoute) => {
        const main = document.querySelector('main');
        const elements = [...document.querySelectorAll('main button, main input:not([type=checkbox]), main select, [role=dialog] button')];
        return {
          heading: main?.querySelector('h1')?.textContent,
          excerpt: (main?.innerText ?? '').slice(0, 330),
          documentWidth: document.documentElement.scrollWidth,
          clippedRegions: [...main?.querySelectorAll('*') ?? []].filter(element => /auto|scroll/.test(getComputedStyle(element).overflowX) && element.scrollWidth > element.clientWidth + 1).slice(0, 8).map(element => [element.className, element.clientWidth, element.scrollWidth]),
          topAction: elements.filter(x => x.getBoundingClientRect().height && x.getBoundingClientRect().top < innerHeight).slice(0, 8).map(x => [x.getAttribute('aria-label') || x.innerText || x.getAttribute('type') || x.tagName, Math.round(x.getBoundingClientRect().height)]),
          dialogs: [...document.querySelectorAll('[role=dialog][open], [role=dialog]:not(dialog),dialog[open]')].map(x => (x.innerText ?? '').slice(0, 220)),
          rail: !!document.querySelector('.telemetry-rail, [aria-label="Key figures"]'),
          assets: captureRoute === '/' ? [...document.querySelectorAll('script[src],link[rel=stylesheet]')].map(x => x.getAttribute('src') || x.getAttribute('href')) : undefined,
        };
      }, route);
      evidence.push({ build, size, width, height, route, status: response?.status(), file, ...metrics });
    };
    for (const [index, route] of routes.entries()) {
      try {
        const response = await open(route, index === 0);
        await capture(route === '/' ? 'home' : route.slice(1).replaceAll('/', '-'), route, response);
      } catch (error) { evidence.push({ build, size, route, error: error.message.split('\n')[0] }); }
    }
    const flows = [
      ['/', 'month-picker', [/choose month/i]],
      ['/', 'global-more', [/^more$/i]],
      [size === 'phone' ? '/transactions' : '/', 'add-transaction', [[size === 'phone' ? 'button' : 'link', /^add transaction$|^add$/i]]],
      ['/transactions', 'ledger-more', [/^more$/i]],
      [build === 'production' ? '/' : '/transactions', 'import-chooser', build === 'production' ? [['link', /^import a statement$/i]] : size === 'phone' ? [/^more$/i, /^import$/i] : [/^import$/i]],
      ['/assistant', 'assistant-built-in', [/^use the built-in assistant$/i]],
      ['/settings/accounts', 'account-editor', [/^add account$|^new account$/i]],
    ];
    for (const [route, name, actions] of flows) {
      if ((name === 'global-more' && size !== 'phone') || (name === 'ledger-more' && build === 'production')) continue;
      try {
        await open(route);
        for (const action of actions) {
          const scope = name === 'global-more' ? page.getByRole('navigation', { name: 'Primary navigation', exact: true }).last() : page;
          const [role, label] = Array.isArray(action) ? action : ['button', action];
          const control = scope.getByRole(role, { name: label }).filter({ visible: true }).first();
          if (name === 'account-editor' && await control.count() === 0) continue;
          if (name === 'assistant-built-in' && await control.count() === 0) {
            await page.getByRole('button', { name: /budget|doing this month/i }).filter({ visible: true }).first().click({ timeout: 4000 });
          } else await control.click({ timeout: 4000 });
        }
        if (name === 'add-transaction' || name === 'import-chooser') await page.waitForTimeout(800);
        await capture(name, `${route} :: ${name}`);
      } catch (error) { evidence.push({ build, size, route, flow: name, error: error.message.split('\n')[0] }); }
    }
    if (size === 'phone') {
      if (build === 'local') {
        try {
          await open('/transactions');
          await page.getByRole('button', { name: 'Filters', exact: true }).click({ timeout: 4000 });
          await capture('activity-filters', '/transactions :: filters');
          await open('/transactions');
          await page.locator('main').getByRole('button', { name: 'More', exact: true }).click({ timeout: 4000 });
          await page.getByRole('button', { name: 'Import', exact: true }).click({ timeout: 4000 });
          await page.getByRole('button', { name: 'CSV', exact: true }).click({ timeout: 4000 });
          await page.getByLabel('CSV file').setInputFiles(path.resolve('src/test/fixtures/import/supported.csv'));
          for (const [label, value] of [['Date column', 'Date'], ['Memo or payee column', 'Memo'], ['Amount column', 'Amount'], ['Status column', 'Status'], ['External ID column', 'External ID']]) {
            await page.getByLabel(label).selectOption(value, { timeout: 4000 });
          }
          await page.getByLabel(/^Positive (values are|=) money out/).check();
          await capture('csv-mapping', '/transactions :: CSV mapping');
          await page.getByRole('button', { name: 'Validate rows' }).click({ timeout: 4000 });
          await capture('csv-validation', '/transactions :: CSV validation');
          await page.getByRole('button', { name: 'Preview import' }).click({ timeout: 4000 });
          await capture('csv-preview', '/transactions :: CSV preview without commit');
        } catch (error) { evidence.push({ build, size, flow: 'populated-flows', error: error.message.split('\n')[0] }); }
      }
      try {
        await open('/settings/appearance');
        await page.getByRole('radio', { name: 'Extra large' }).check({ force: true, timeout: 4000 });
        for (const route of ['/', '/transactions', '/add', '/budget', '/settings/accounts']) {
          const response = await open(route);
          await capture(`xl-${route === '/' ? 'home' : route.slice(1).replaceAll('/', '-')}`, route + ' :: XL', response);
        }
      } catch (error) { evidence.push({ build, size, flow: 'extra-large', error: error.message.split('\n')[0] }); }
    }
    await context.close();
  }));
}

(async () => {
  const mode = process.argv[2];
  const browser = await chromium.launch(mode === 'local' ? { args: ['--no-proxy-server'] } : {});
  let server;
  try {
    if (mode === 'local') {
      const { preview } = await import('vite');
      const app = await preview({ preview: { host: '127.0.0.1', port: 5176, strictPort: true } });
      server = app.httpServer;
      await audit(browser, 'http://127.0.0.1:5176', mode);
    } else {
      await audit(browser, 'https://personal-finance-app-one-omega.vercel.app', 'production');
    }
  } finally {
    await browser.close();
    await server?.close();
    fs.writeFileSync(path.join(directory, `web-${mode}.json`), JSON.stringify(evidence, null, 2) + '\n');
    console.log(`${mode}: ${evidence.filter(item => item.file).length} screenshots, ${evidence.filter(item => item.error).length} capture errors`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
