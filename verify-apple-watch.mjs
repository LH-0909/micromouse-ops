import { createRequire } from 'node:module';
import fs from 'node:fs';

const { chromium } = createRequire('D:/LH/deltaforce-replica/package.json')('playwright');
const executablePath = 'C:/Users/ALIENWARE/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe';
const base = 'http://127.0.0.1:4190/index.html';

const browser = await chromium.launch({ headless: true, executablePath });
const report = {};

async function scrollThrough(page) {
  await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; });
  const height = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < height; y += 500) {
    await page.evaluate(y => window.scrollTo(0, y), y);
    await page.waitForTimeout(160);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
}

async function measure(page, name, errors, failed) {
  const data = await page.evaluate(() => {
    const css = selector => getComputedStyle(document.querySelector(selector));
    return {
      title: document.title,
      viewport: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      height: document.body.scrollHeight,
      h1: { text: document.querySelector('.intro h1').textContent.trim(), size: css('.intro h1').fontSize, weight: css('.intro h1').fontWeight, family: css('.intro h1').fontFamily },
      colors: {
        body: css('body').backgroundColor,
        models: css('.models').backgroundColor,
        benefits: css('.benefits').backgroundColor,
        editorial: css('.editorial').backgroundColor,
        pairing: css('.pairing').backgroundColor,
        button: css('.button-primary').backgroundColor,
        ink: css('body').color,
        link: css('.section-link').color
      },
      sections: [...document.querySelectorAll('main > section')].map(section => ({ id: section.id, height: Math.round(section.getBoundingClientRect().height), background: getComputedStyle(section).backgroundColor })),
      counts: {
        cards: document.querySelectorAll('.model-card').length,
        benefits: document.querySelectorAll('.benefit-card').length,
        algorithms: document.querySelectorAll('.algo-strip').length,
        colors: document.querySelectorAll('.color-dot').length,
        faqs: document.querySelectorAll('.faq-item').length
      },
      fonts: {
        status: document.fonts.status,
        display: document.fonts.check('600 80px "SF Pro Display"'),
        pingfang: document.fonts.check('400 17px "SF Pro SC"'),
        text: document.fonts.check('400 17px "SF Pro Text"')
      },
      revealPending: document.querySelectorAll('.reveal:not(.is-visible)').length,
      brokenImages: [...document.images].filter(img => !img.complete || !img.naturalWidth).map(img => img.getAttribute('src'))
    };
  });
  data.errors = errors;
  data.failed = failed;
  report[name] = data;
}

for (const mode of ['desktop', 'mobile']) {
  const viewport = mode === 'desktop' ? { width: 1440, height: 1000 } : { width: 390, height: 844 };
  const page = await browser.newPage({ viewport });
  const errors = [];
  const failed = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
  page.on('response', response => { if (response.status() >= 400) failed.push({ status: response.status(), url: response.url() }); });

  await page.goto(base, { waitUntil: 'networkidle', timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await scrollThrough(page);
  await measure(page, mode, errors, failed);
  await page.screenshot({ path: `${mode}-apple-watch.png`, fullPage: true });

  if (mode === 'desktop') {
    const interactions = {};
    await page.locator('.model-card').first().locator('.color-dot').nth(1).click();
    interactions.color = await page.evaluate(() => ({
      c1: document.querySelector('.model-card').style.getPropertyValue('--c1'),
      label: document.querySelector('.model-card .color-name').textContent
    }));

    await page.locator('#benefit-next').click();
    await page.waitForTimeout(700);
    interactions.carousel = await page.evaluate(() => ({
      scrollLeft: Math.round(document.querySelector('#benefit-track').scrollLeft),
      progress: document.querySelector('#benefit-progress').style.width
    }));

    await page.locator('[data-open-work="editor"]').first().click();
    await page.waitForTimeout(2200);
    interactions.workbench = await page.evaluate(() => ({
      open: document.querySelector('#workbench-dialog').open,
      src: document.querySelector('#workbench-frame').getAttribute('src'),
      loadingHidden: document.querySelector('#workbench-loading').classList.contains('is-hidden'),
      title: document.querySelector('#workbench-title').textContent
    }));
    await page.screenshot({ path: 'desktop-workbench.png' });
    await page.locator('#workbench-close').click();
    await page.waitForTimeout(250);

    await page.locator('[data-compare-open]').first().click();
    await page.waitForTimeout(250);
    interactions.compare = await page.evaluate(() => ({
      open: document.querySelector('#compare-dialog').open,
      rows: document.querySelectorAll('.compare-table tbody tr').length
    }));
    await page.locator('[data-close-dialog="compare-dialog"]').click();
    await page.waitForTimeout(200);

    await page.locator('#search-open').click();
    await page.locator('#search-input').fill('竞速');
    await page.waitForTimeout(200);
    interactions.search = { results: await page.locator('.search-result').count() };
    await page.locator('#search-close').click();
    await page.waitForTimeout(150);
    report.interactions = interactions;
  } else {
    report.mobileMenu = await page.locator('#menu-open').isVisible();
    await page.locator('#menu-open').click();
    await page.waitForTimeout(250);
    report.mobileMenuOpen = await page.evaluate(() => !document.querySelector('#mobile-menu').hidden);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    report.mobileMenuClosed = await page.evaluate(() => document.querySelector('#mobile-menu').hidden);
  }
  await page.close();
}

await browser.close();
fs.writeFileSync('apple-watch-verification.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
