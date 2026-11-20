const {chromium} = require('playwright');
const path = require('node:path');
const fs = require('node:fs/promises');

const local = 'http://127.0.0.1:4186';
const deployed = 'https://personal-finance-app-one-omega.vercel.app';
async function shot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({path:path.join(__dirname,'flows',name + '.png'), animations:'disabled',fullPage:true});
}
async function audit(browser) {
  const page = await browser.newPage({viewport:{width:375,height:812},colorScheme:'dark',hasTouch:true});
  page.setDefaultTimeout(10000);
  const results = {};
  async function tryFlow(name, run) {
    try { await run(); results[name]='captured'; console.log(name); }
    catch (error) { results[name]=String(error); console.log(name + ': ' + String(error).split('\n')[0]); }
  }
  const button = (name) => page.getByRole('button',{name,exact:true});
  const go = async (route) => {
    await page.goto(local + route);
    await page.locator('#root[data-state=ready]').waitFor();
    await page.locator('main h1,main h2').filter({hasNotText:/^Loading/}).first().waitFor();
  };
  await tryFlow('deployed account to Add', async () => {
    await page.goto(deployed + '/');
    await page.getByRole('link',{name:'Set up an account',exact:true}).click();
    await page.getByLabel('Account name',{exact:true}).fill('Audit checking');
    await button('Create account').click();
    await page.locator('.meridian-tabbar').getByRole('button',{name:'Add',exact:true}).click();
    await page.getByRole('heading',{name:'Add transaction',exact:true}).waitFor();
    await shot(page,'deployed-add-after-setup-375');
    await button('Scan a receipt instead').click();
    await page.getByRole('dialog',{name:'Scan a receipt'}).waitFor();
    await shot(page,'deployed-scan-dialog-375');
    await button('Type instead').click();
    await page.getByRole('dialog',{name:'Scan a receipt'}).waitFor({state:'hidden'});
  });
  await tryFlow('import chooser and CSV review',async () => {
    await go('/transactions?seed=1');
    await page.getByRole('main').getByRole('button',{name:'More',exact:true}).click();
    await page.getByRole('button',{name:'Import',exact:true}).click();
    await page.getByRole('dialog',{name:'Import transactions',exact:true}).waitFor();
    await shot(page,'local-import-chooser-375');
    await button('CSV').click();
    await page.locator('input[type=file]').setInputFiles(path.join(process.env.MERIDIAN_AUDIT_WORKTREE,'src/test/fixtures/import/supported.csv'));
    for (const [label,column] of [['Date column','Date'],['Memo or payee column','Memo'],['Amount column','Amount'],['Status column','Status'],['External ID column','External ID']]) {
      await page.getByLabel(label).selectOption(column);
    }
    await page.getByLabel(/^Positive (values are|=) money out/).check();
    await shot(page,'local-import-map-375');
    await button('Validate rows').click();
    await button('Preview import').waitFor();
    await button('Preview import').click();
    await page.getByRole('button',{name:/^Import [0-9]+( transactions)?$/}).waitFor();
    await shot(page,'local-import-review-375');
    await button('Cancel import').click();
  });
  await tryFlow('built-in Ask',async () => {
    await go('/assistant?seed=history');
    await button('Use the built-in assistant').click();
    await button('How am I doing this month?').click();
    await page.getByRole('article',{name:'Answer from Built-in (on this device)'}).waitFor();
    await shot(page,'local-ask-answer-375');
  });
  await tryFlow('account sizes and caption',async () => {
    await go('/settings/accounts?seed=history');
    await page.evaluate(() => document.documentElement.dataset.textSize='xl');
    results.accountActionsXL = await page.getByRole('main').getByRole('button').evaluateAll(elements => elements
      .map(el => ({label:el.getAttribute('aria-label') || el.textContent.trim(),
                  width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height})));
    await go('/reports?month=2026-08');
    const caption = page.locator('.reports-mix caption');
    await caption.waitFor();
    results.caption = await caption.evaluate(el => {
      const {width,height} = el.getBoundingClientRect();
      return {width,height, copy:el.textContent.trim()};
    });
  });
  await fs.writeFile(path.join(__dirname,'flows','flow-results.json'),JSON.stringify(results,null,2));
  await page.close();
}

(async () => {
  await fs.mkdir(path.join(__dirname,'flows'),{recursive:true});
  const browser = await chromium.launch({channel:'chromium',executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
  try { await audit(browser); }
  finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1;});
