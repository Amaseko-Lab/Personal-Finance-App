const {chromium} = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');

const output = path.join(__dirname, 'layout-follow-up');
const origin = 'http://127.0.0.1:4186';
const budget = {};
const density = {};
const settings = {};
const results = { budget, density, settings };

async function capture(page, file) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({path: path.join(output, file + '.png'), animations:'disabled'});
  return await page.evaluate(() => {
    const box = el => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return Object.fromEntries(['x','y','width','height'].map(k => [k, +r[k].toFixed(2)]));
    };
    const main = document.querySelector('main');
    const bottom = document.querySelector('.meridian-tabbar')?.getBoundingClientRect()?.top ?? innerHeight;
    return {
      title: box(main.querySelector('h1')),
      contentTop: box(main.querySelector('.settings-section, .settings-appearance, .settings-group')),
      addAction: box(main.querySelector('.meridian-page-header__actions button')),
      back: box(main.querySelector('.settings-back')),
      headingFlow: [...main.querySelectorAll('h1,h2,h3')].filter(el=>el.getBoundingClientRect().width>1)
        .slice(0,18).map(el=>[el.textContent.trim(),box(el)]),
      disclosures: [...main.querySelectorAll('summary,[aria-expanded]')]
        .filter(e=>e.getBoundingClientRect().width>1).slice(0,20)
        .map(el=>[(el.getAttribute('aria-label') || el.textContent).trim().replace(/\s+/g,' '),box(el)]),
      aboveBarText: bottom,
      horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
}

async function go(page, route) {
  await page.goto(origin + route, {waitUntil:'domcontentloaded'});
  await page.locator('#root[data-state=ready]').waitFor({timeout:45000});
  await page.locator('main h1, main h2').filter({hasNotText:/^Loading/}).first().waitFor();
  await page.evaluate(()=>document.fonts.ready);
}

async function phone(browser, size) {
  const page = await browser.newPage({viewport:{width:375,height:812},colorScheme:'dark',hasTouch:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  if (size === 'xl') await page.addInitScript(()=>localStorage.setItem('meridian.textsize.v1','xl'));
  await go(page, '/budget?seed=history&month=2026-05');
  const find = month => page.getByRole('button',{name:new RegExp('Choose month, '+month+' 2026')});
  for (const month of ['May','September']) {
    if (month === 'September') {
      await find('May').click();
      await page.getByRole('button',{name:'September 2026',exact:true}).click();
    }
    await find(month).waitFor();
    const data = await capture(page, 'budget-'+month.toLowerCase()+'-'+size);
    budget[month+'-'+size] = {
      left: await page.getByRole('button',{name:'Previous month',exact:true}).boundingBox(),
      right: await page.getByRole('button',{name:'Next month',exact:true}).boundingBox(),
      label: await find(month).boundingBox(),
      help: await page.getByRole('button',{name:/Ready to assign/}).first().boundingBox(),
      heading: data.title,
      computed: await page.locator('.meridian-page-header__actions').evaluate(e=>({
        justifySelf:getComputedStyle(e).justifySelf,
        width:e.getBoundingClientRect().width,
        contentWidth:document.querySelector('main').getBoundingClientRect().width,
      })),
    };
  }
  for (const [name,route,extra] of [['goals','/goals?month=2026-08'],['plan','/plan'],['reports','/reports?month=2026-08'],['investments','/investments?seed=portfolio']]) {
    await go(page, route);
    density[name+'-'+size] = await capture(page,name+'-'+size);
  }
  for (const name of ['','accounts','categories','rules','data','sync','ai-providers','appearance']) {
    await go(page,'/settings' + (name ? '/' + name : ''));
    settings[(name || 'index')+'-'+size] = await capture(page,'settings-'+(name || 'index')+'-'+size);
  }
  await page.close();
}

async function home(browser, size) {
  const page = await browser.newPage({
    viewport:{width:size==='wide'?1440:375,height:size==='wide'?1000:812},colorScheme:'dark',hasTouch:size!=='wide',reducedMotion:'reduce',
  });
  if (size === 'xl') await page.addInitScript(()=>localStorage.setItem('meridian.textsize.v1','xl'));
  await go(page, '/?seed=large&month=2025-12');
  const data = await capture(page, 'home-large-'+size);
  const model = await page.evaluate(() => {
    const main = document.querySelector('main');
    const bbox = (e) => e ? +e.getBoundingClientRect().y.toFixed(1) : null;
    const recent = [...main.querySelectorAll('h2')].find(e => /^Recent/.test(e.textContent.trim()))?.closest('section');
    return {
      transactionCount: JSON.parse(document.querySelector('#root').dataset.stateJson).transactionCount,
      recentRows: [...(recent?.querySelectorAll('li') ?? [])].length,
      recentText: recent?.innerText,
      attentionRows: main.querySelectorAll('.mobile-home__attention-list li').length,
      goals: bbox([...main.querySelectorAll('h2')].find(e=>e.textContent.trim()==='Goals')),
      summary: bbox(main.querySelector('.mobile-home__networth')),
    };
  });
  density['home-large-'+size] = {...data,...model};
  await page.close();
}

(async()=>{
  await fs.mkdir(output,{recursive:true});
  const browser = await chromium.launch({channel:'chromium',executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
  try {
    for (const size of ['m','xl']) await phone(browser,size);
    for (const size of ['m','xl','wide']) await home(browser,size);
  } finally {
    await fs.writeFile(path.join(output,'measurements.json'), JSON.stringify(results,null,2));
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
