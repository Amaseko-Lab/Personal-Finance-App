const { chromium } = require('playwright');
const axe = require('axe-core');
const fs = require('node:fs/promises');
const path = require('node:path');

const origin = process.argv[2];
const label = process.argv[3];
const output = path.join(__dirname, label);
const local = label === 'local';
const routes = [
  ['home', '/'], ['activity', '/transactions'], ['add', '/add'], ['budget', '/budget'],
  ['goals', '/goals'], ['plan', '/plan'], ['net-worth', '/net-worth'], ['reports', '/reports'],
  ['investments', '/investments'], ['ask', '/assistant'], ['settings', '/settings'],
  ...['accounts', 'categories', 'rules', 'data', 'sync', 'ai-providers', 'appearance']
    .map(section => [section, '/settings/' + section]),
  ['design-system', '/design-system'],
];

async function capture(page, file, runAxe) {
  await page.evaluate(() => document.fonts.ready);
  const metrics = await page.evaluate(() => {
    const rect = element => {
      const {width, height} = element.getBoundingClientRect();
      return [Math.round(width), Math.round(height)];
    };
    return {
      url: location.pathname + location.search,
      heading: [...document.querySelectorAll('main h1, main h2')].map(e => e.textContent.trim()).slice(0,12),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      internalScroll: [...document.querySelectorAll('main div,main section')].filter(e =>
        e.clientWidth && e.scrollWidth > e.clientWidth + 3 && ['scroll','auto'].includes(getComputedStyle(e).overflowX)
      ).map(e => [e.className, e.clientWidth, e.scrollWidth]).slice(0,8),
      smallButtons: [...document.querySelectorAll('main button,.meridian-tabbar button')]
        .map(e => [e.getAttribute('aria-label') ?? e.textContent.trim(), ...rect(e)])
        .filter(([,w,h]) => w && h && (w < 48 || h < 48)).slice(0,35),
      stylesheet: [...document.querySelectorAll('link[rel="stylesheet"]')].map(e => new URL(e.href).pathname),
      cssViewport: innerWidth,
      textSize: document.documentElement.dataset.textSize ?? 'm',
      theme: document.documentElement.dataset.theme,
    };
  });
  await page.screenshot({ path: path.join(output, file + '.png'), animations: 'disabled', fullPage: true, timeout: 12000 });
  if (runAxe) {
    try {
      await page.evaluate(axe.source);
      const violations = await page.evaluate(async () => (await window.axe.run({
        runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa','wcag22aa']}
      })).violations.map(v => ({id:v.id, impact:v.impact, targets:v.nodes.map(n => n.target).slice(0,8)})));
      metrics.axe = violations;
    } catch (error) {
      metrics.axeError = String(error);
    }
  }
  return metrics;
}

async function audit(browser, width, height, textSize) {
  const context = await browser.newContext({
    viewport:{width,height}, deviceScaleFactor:1, hasTouch:width < 768,
    colorScheme:'dark', reducedMotion:'reduce',
  });
  if (textSize === 'xl') {
    await context.addInitScript(() => localStorage.setItem('meridian.textsize.v1', 'xl'));
  }
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const suffix = width + (textSize === 'xl' ? '-xl' : '');
  const results = {};
  const collection = textSize === 'xl'
    ? routes.filter(([id]) => ['home','add','budget','goals','plan','reports','accounts','appearance'].includes(id))
    : routes;
  try {
    for (const [id, route] of collection) {
      const file = id + '-' + suffix;
      try {
        const query = local ? (id === 'investments' ? '?seed=portfolio' : '?seed=history&month=2026-08') : '';
        const response = await page.goto(origin + route + query, { waitUntil: 'domcontentloaded', timeout: 20000 });
        if (local) await page.locator('#root[data-state=ready]').waitFor({timeout: 16000});
        await page.locator('main h1, main h2').filter({hasNotText:/^Opening your local database|^Loading/}).first().waitFor({timeout:16000});
        results[file] = await capture(page, file, width === 375);
        results[file].status = response?.status();
        console.log(label, file, results[file].heading[0], results[file].overflow);
      } catch (error) {
        results[file] = { error: String(error) };
        console.log(label, file, String(error).split('\n')[0]);
      }
    }
    if (width === 375 && textSize === 'm') {
      const flows = [
        ['month-picker', '/budget', () => page.getByRole('button', {name:/Choose month/}).first().click()],
        ['more', '/', () => page.locator('.meridian-tabbar').getByRole('button', {name:'More',exact:true}).click()],
        ['scan', '/add', () => page.getByRole('button', {name:'Scan a receipt instead',exact:true}).click()],
        ['account-setup', '/transactions?setup=account', async () => {
          await page.getByRole('textbox', {name:'Account name'}).waitFor();
        }],
        ['plan-assumptions', '/plan', () => page.getByRole('button',{name:/Adjust assumptions/}).click()],
        ['reports-cash-flow', '/reports', () => page.getByRole('tab',{name:/Cash flow/}).click()],
        ['activity-filters', '/transactions', () => page.getByRole('button',{name:/^Filters/}).first().click()],
      ];
      for (const [id, route, open] of flows) {
        if ((!local && ['plan-assumptions','reports-cash-flow','activity-filters'].includes(id)) ||
            (local && id === 'account-setup')) continue;
        const file = id + '-' + suffix;
        try {
          await page.goto(origin + route + (local ? '?seed=history&month=2026-08' : ''), {waitUntil:'domcontentloaded'});
          await page.locator('main h1, main h2').filter({hasNotText:/^Opening your local database|^Loading/}).first().waitFor({timeout:16000});
          await open();
          results[file] = await capture(page, file, true);
        } catch (error) {
          results[file] = {error:String(error)};
        }
      }
    }
  } finally {
    await fs.writeFile(path.join(output, 'measurements-' + suffix + '.json'), JSON.stringify(results,null,2));
    await context.close();
  }
}

(async () => {
  await fs.mkdir(output,{recursive:true});
  const browser = await chromium.launch({channel:'chromium',
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {})});
  try {
    for (const [width,height,size] of [[375,812,'m'],[768,1024,'m'],[1440,1000,'m'],[375,812,'xl']]) {
      await audit(browser,width,height,size);
    }
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
