// Navigation spike (spec 6.1 and 14.3, item 3): drives the temporary /dev/spike-nav routes.
//   node spikes/nav.spike.js <dist> [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');

const { chromium, serveDir, openPage, recorder, testId } = require('./lib/harness');

const [dist, shotDir] = process.argv.slice(2);
if (!dist) {
  console.error('usage: node spikes/nav.spike.js <dist> [screenshotDir]');
  process.exit(2);
}

(async () => {
  const report = recorder('nav');
  const { check, facts } = report;
  const server = await serveDir(dist);
  const browser = await chromium.launch();
  try {
    const { page, errors } = await openPage(browser);
    // Screens that are mounted but not focused keep their elements in the DOM. A screen under a pushed stack
    // screen is display:none, but a visited tab that is not focused is only `inert` and z-index -1: it still
    // has a box, so Playwright's :visible, getByTestId and getByRole all match it. Every lookup here
    // therefore asks for the element that is visible AND outside any inert subtree.
    const visible = (id) => page.locator(`${testId(id)}:not([inert] *):visible`);
    const pathname = () => new URL(page.url()).pathname;
    const save = async (name) => {
      if (!shotDir) return;
      fs.mkdirSync(shotDir, { recursive: true });
      await page.screenshot({ path: path.join(shotDir, name) });
    };

    await page.goto(`${server.url}/dev/spike-nav`, { waitUntil: 'networkidle' });
    await visible('spike-tab-bar').waitFor();
    check('tabs: the custom tab bar renders with four tabs and the centre button', (await visible('spike-tab-bar').locator('[role="tab"]').count()) === 4 && (await visible('tab-centre').count()) === 1);
    check('tabs: order is Home, Journey, [centre], Talk, You', (await visible('spike-tab-bar').innerText()).replace(/\s+/g, ' ') === 'Home Journey I need a moment Talk You', await visible('spike-tab-bar').innerText());
    check('tabs: Home is the first tab and is selected', (await visible('frame-title').innerText()) === 'Home' && (await visible('tab-index').getAttribute('aria-selected')) === 'true');
    await save('nav-1-home.png');

    for (const [name, title] of [['journey', 'Journey'], ['talk', 'Talk'], ['you', 'You'], ['index', 'Home']]) {
      await visible(`tab-${name}`).click();
      await visible(`tab-body-${name}`).waitFor();
      const selected = await visible(`tab-${name}`).getAttribute('aria-selected');
      const titles = await visible('frame-title').allInnerTexts();
      check(`tabs: tapping ${title} shows only that tab`, titles.length === 1 && titles[0] === title && selected === 'true', { titles, selected, path: pathname() });
      if (name === 'journey') facts.journeyPath = pathname();
    }
    // All four tabs have been visited and Home is focused: what each locator strategy matches.
    facts.helpButtonMatchesWithFourTabsMounted = {
      'getByTestId': await page.getByTestId('help-button').count(),
      ':visible': await page.locator(`${testId('help-button')}:visible`).count(),
      "getByRole('button', { name: 'Get help now' })": await page.getByRole('button', { name: 'Get help now' }).count(),
      ':not([inert] *):visible': await visible('help-button').count(),
    };
    facts.unfocusedTabScreens = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="frame-title"]')].map((el) => {
        const marks = new Set();
        for (let node = el; node && node !== document.body; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (node.hasAttribute('inert')) marks.add('inert');
          if (style.display === 'none') marks.add('display:none');
          if (style.zIndex === '-1') marks.add('z-index:-1');
        }
        return `${el.textContent}: ${[...marks].join(' + ') || 'focused'}`;
      })
    );
    check(
      'tabs: unfocused tab screens stay mounted and are inert, not display:none',
      facts.helpButtonMatchesWithFourTabsMounted[':visible'] === 4 && facts.helpButtonMatchesWithFourTabsMounted[':not([inert] *):visible'] === 1,
      facts.helpButtonMatchesWithFourTabsMounted
    );

    await visible('tab-centre').click();
    await visible('flow-body').waitFor();
    facts.flowPath = pathname();
    check('stack: the centre button pushes the flow screen over the tabs', pathname() === '/dev/spike-nav/flow' && (await visible('frame-title').allInnerTexts()).join('|') === 'Flow screen', pathname());
    check('stack: the tab bar is not visible under the pushed screen', (await visible('spike-tab-bar').count()) === 0);
    check('stack: the screens under the pushed screen are display:none (plain :visible sees one Help button)', (await page.locator(`${testId('help-button')}:visible`).count()) === 1);
    await save('nav-2-flow.png');

    await visible('open-sheet').click();
    await visible('overlay-sheet').waitFor();
    await save('nav-3-overlay.png');
    check('overlay: the sheet opens over the stack screen', (await visible('sheet-state').innerText()) === 'Sheet open: Report a reply');

    const geometry = await page.evaluate(() => {
      const box = (id) => {
        const all = [...document.querySelectorAll(`[data-testid="${id}"]`)].filter((el) => el.getClientRects().length > 0);
        const r = all[all.length - 1].getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
      };
      const hit = (b) => document.elementFromPoint(b.cx, b.cy)?.closest('[data-testid]')?.getAttribute('data-testid') ?? null;
      const header = box('frame-header');
      const help = box('help-button');
      const host = box('overlay-host');
      const scrim = box('overlay-scrim');
      const openButton = box('open-sheet');
      return {
        headerBottom: header.bottom,
        hostTop: host.top,
        scrimTop: scrim.top,
        helpBox: help,
        hitAtHelp: hit(help),
        hitAtOpenSheetButton: hit(openButton),
        nativeDialogs: document.querySelectorAll('dialog,[aria-modal="true"]').length,
      };
    });
    facts.overlayGeometry = geometry;
    check('overlay: the host and its scrim start at the bottom edge of the header row', geometry.hostTop === geometry.headerBottom && geometry.scrimTop === geometry.headerBottom, geometry);
    check('overlay: the Help button is visible while the sheet is open', (await visible('help-button').count()) === 1 && (await visible('help-button').isVisible()));
    check('overlay: the topmost element at the Help button is the Help button', geometry.hitAtHelp === 'help-button', geometry.hitAtHelp);
    check('overlay: the scrim covers the screen content below the header', geometry.hitAtOpenSheetButton === 'overlay-scrim', geometry.hitAtOpenSheetButton);
    check('overlay: no <dialog> or aria-modal element is used', geometry.nativeDialogs === 0);

    // A real click: Playwright refuses to click an element that another element would intercept.
    await visible('help-button').click({ timeout: 5000 });
    check('overlay: the Help button receives the click while the sheet is open', (await visible('help-count').innerText()) === 'Help pressed 1', await visible('help-count').innerText());
    check('overlay: the sheet is still open after the Help click', (await visible('overlay-sheet').count()) === 1);

    let covered = false;
    try {
      await visible('open-sheet').click({ trial: true, timeout: 1500 });
    } catch {
      covered = true;
    }
    check('overlay: a button under the scrim cannot be clicked', covered);

    await visible('overlay-close').click();
    await visible('overlay-sheet').waitFor({ state: 'detached' });
    check('overlay: Close removes the host from the tree', (await page.locator(testId('overlay-host')).count()) === 0);

    await visible('open-sheet').click();
    await visible('overlay-sheet').waitFor();
    await visible('overlay-scrim').click({ position: { x: 20, y: 20 } });
    check('overlay: tapping the scrim closes the sheet', (await page.locator(testId('overlay-host')).count()) === 0);

    await visible('flow-back').click();
    await visible('spike-tab-bar').waitFor();
    check('stack: router.back() returns to the tabs', pathname() === '/dev/spike-nav' && (await visible('frame-title').allInnerTexts()).join('|') === 'Home', pathname());

    await visible('tab-centre').click();
    await visible('flow-body').waitFor();
    await page.goBack();
    await visible('spike-tab-bar').waitFor();
    check('stack: the browser Back button also pops the flow screen', pathname() === '/dev/spike-nav');

    await page.goto(`${server.url}/dev/spike-nav/flow`, { waitUntil: 'networkidle' });
    await visible('flow-body').waitFor();
    check('stack: the flow screen opens from a direct link', (await visible('frame-title').allInnerTexts()).join('|') === 'Flow screen');
    await page.goto(`${server.url}/dev/spike-nav/talk`, { waitUntil: 'networkidle' });
    await visible('tab-body-talk').waitFor();
    check('tabs: a tab opens from a direct link with the group name left out of the URL', (await visible('tab-talk').getAttribute('aria-selected')) === 'true');

    check('no console or page errors', errors.length === 0, errors);
  } finally {
    await browser.close();
    await server.close();
  }
  report.finish();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
