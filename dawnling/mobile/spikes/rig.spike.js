// Pet-rig spike (spec 4.1 and 14.3, item 1): drives /dev/spike in two exported web builds.
//   node spikes/rig.spike.js <normalDist> <e2eDist> [screenshotDir]
// <e2eDist> must have been exported with EXPO_PUBLIC_E2E=1.
const fs = require('node:fs');
const path = require('node:path');

const { chromium, serveDir, openPage, recorder, testId } = require('./lib/harness');

const [normalDist, e2eDist, shotDir] = process.argv.slice(2);
if (!normalDist || !e2eDist) {
  console.error('usage: node spikes/rig.spike.js <normalDist> <e2eDist> [screenshotDir]');
  process.exit(2);
}

const LAYERS = ['back', 'body', 'signature', 'face', 'fx'];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function open(browser, baseUrl, contextOptions) {
  const session = await openPage(browser, contextOptions);
  await session.page.goto(`${baseUrl}/dev/spike`, { waitUntil: 'networkidle' });
  await session.page.waitForSelector(testId('spike-pet'));
  return session;
}

const petShot = (page) => page.locator(testId('spike-pet')).screenshot();
const text = (page, id) => page.locator(testId(id)).innerText();

/** What the DOM looks like: one static svg per absolutely-positioned wrapper. */
function inspectRig(page) {
  return page.evaluate((layers) => {
    const pet = document.querySelector('[data-testid="spike-pet"]');
    return {
      role: pet.getAttribute('role'),
      ariaLabel: pet.getAttribute('aria-label'),
      svgCount: pet.querySelectorAll('svg').length,
      layers: layers.map((id) => {
        const wrapper = pet.querySelector(`[data-testid="spike-layer-${id}"]`);
        const style = getComputedStyle(wrapper);
        const box = wrapper.getBoundingClientRect();
        const svgs = wrapper.querySelectorAll('svg');
        return {
          id,
          position: style.position,
          width: style.width,
          height: style.height,
          left: Math.round(box.left),
          transformOrigin: style.transformOrigin,
          transform: style.transform,
          opacity: style.opacity,
          svgCount: svgs.length,
          viewBox: svgs[0]?.getAttribute('viewBox') ?? null,
          shapeCount: svgs[0]?.querySelectorAll('ellipse,circle,path').length ?? 0,
          groupTransform: svgs[0]?.querySelector('g[transform]')?.getAttribute('transform') ?? null,
        };
      }),
    };
  }, LAYERS);
}

const layerState = (page) =>
  page.evaluate(
    (layers) =>
      Object.fromEntries(
        layers.map((id) => {
          const style = getComputedStyle(document.querySelector(`[data-testid="spike-layer-${id}"]`));
          return [id, `${style.transform} / ${style.opacity}`];
        })
      ),
    LAYERS
  );

const faceMarkup = (page) => page.locator(`${testId('spike-layer-face')} svg`).innerHTML();

/** Counts DOM mutations for `ms`: inside the svg elements, and on the wrappers' own style attribute. */
function countMutations(page, ms) {
  return page.evaluate(
    (duration) =>
      new Promise((resolve) => {
        const pet = document.querySelector('[data-testid="spike-pet"]');
        let insideSvg = 0;
        let wrapperStyle = 0;
        const observer = new MutationObserver((records) => {
          for (const record of records) {
            const element = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            if (element && element.closest('svg')) insideSvg += 1;
            else if (record.type === 'attributes' && record.attributeName === 'style') wrapperStyle += 1;
          }
        });
        observer.observe(pet, { attributes: true, childList: true, characterData: true, subtree: true });
        setTimeout(() => {
          observer.disconnect();
          resolve({ insideSvg, wrapperStyle });
        }, duration);
      }),
    ms
  );
}

(async () => {
  const report = recorder('rig');
  const { check, facts } = report;
  const save = (name, buffer) => {
    if (shotDir) {
      fs.mkdirSync(shotDir, { recursive: true });
      fs.writeFileSync(path.join(shotDir, name), buffer);
    }
  };
  const normal = await serveDir(normalDist);
  const e2e = await serveDir(e2eDist);
  const browser = await chromium.launch();
  try {
    // ---- Normal build: structure, motion, pose swap -------------------------------------------------
    {
      const { page, errors, context } = await open(browser, normal.url);
      check('normal: motion mode is "animated"', (await text(page, 'spike-motion-mode')) === 'animated');

      const rig = await inspectRig(page);
      facts.rigDom = rig;
      check('five svg elements in the DOM, one per layer', rig.svgCount === 5 && rig.layers.every((l) => l.svgCount === 1));
      check('every svg has viewBox "0 0 200 200"', rig.layers.every((l) => l.viewBox === '0 0 200 200'));
      check(
        'wrappers are absolutely positioned and the same size',
        rig.layers.every((l) => l.position === 'absolute' && l.width === rig.layers[0].width && l.height === rig.layers[0].height && l.left === rig.layers[0].left),
        rig.layers.map((l) => `${l.id}:${l.position} ${l.width}x${l.height}`)
      );
      check('transformOrigin "50% 85%" reaches the DOM as the ground centre', rig.layers.every((l) => l.transformOrigin === '140px 238px'), rig.layers[1].transformOrigin);
      check('static <G transform> (stage scale) reaches the DOM', /scale\(0\.86\)/.test(rig.layers[1].groupTransform ?? ''), rig.layers[1].groupTransform);
      check('the pet is one labelled image', rig.role === 'img' && /^Pebb the Cairnlet, stage 3 of 5 \(Finder\), looking content$/.test(rig.ariaLabel ?? ''), rig.ariaLabel);

      const a = await petShot(page);
      const stateA = await layerState(page);
      await sleep(1000);
      const b = await petShot(page);
      const stateB = await layerState(page);
      save('rig-normal-content-t0.png', a);
      save('rig-normal-content-t1.png', b);
      check('normal: two screenshots 1 s apart differ (it animates)', !a.equals(b));
      check('normal: the body wrapper transform changes over time', stateA.body !== stateB.body, { t0: stateA.body, t1: stateB.body });
      check('normal: the back (shadow) wrapper never moves', stateA.back === stateB.back, stateA.back);

      const mutations = await countMutations(page, 1000);
      facts.normalMutationsIn1s = mutations;
      check('normal: nothing inside any svg is mutated while it animates', mutations.insideSvg === 0, mutations);
      check('normal: the wrappers\' style is what animates', mutations.wrapperStyle > 10, mutations);

      const faceBefore = await faceMarkup(page);
      await page.locator(testId('spike-pose-joyful')).click();
      await page.waitForFunction(() => document.querySelector('[data-testid="spike-pose-label"]').textContent === 'Looking joyful');
      await sleep(300);
      const faceAfter = await faceMarkup(page);
      check('normal: pose swap replaces the face svg content', faceBefore !== faceAfter);
      check('normal: face wrapper is back at opacity 1 after the 200 ms fade', (await layerState(page)).face.endsWith('/ 1'), (await layerState(page)).face);
      check('normal: aria-label follows the pose', (await inspectRig(page)).ariaLabel.endsWith('looking joyful'));
      save('rig-normal-joyful.png', await petShot(page));

      await page.locator(testId('spike-pose-sleepy')).click();
      await page.waitForFunction(() => document.querySelector('[data-testid="spike-pose-label"]').textContent === 'Looking sleepy');
      await sleep(300);
      const fxShapes = (await inspectRig(page)).layers.find((l) => l.id === 'fx').shapeCount;
      check('normal: the sleepy pose puts the "z" in the fx layer', fxShapes === 1, fxShapes);
      const fx0 = (await layerState(page)).fx;
      await sleep(700);
      const fx1 = (await layerState(page)).fx;
      check('normal: the fx wrapper drifts and fades (transform and opacity only)', fx0 !== fx1, { t0: fx0, t1: fx1 });
      check('normal: no console or page errors', errors.length === 0, errors);
      await context.close();
    }

    // ---- E2E build: frozen, static poses, deterministic swaps ----------------------------------------
    let e2eContent;
    {
      const { page, errors, context } = await open(browser, e2e.url);
      check('e2e: motion mode is "static-e2e"', (await text(page, 'spike-motion-mode')) === 'static-e2e');
      const a = await petShot(page);
      const fullA = await page.screenshot();
      const stateA = await layerState(page);
      await sleep(1000);
      const b = await petShot(page);
      const fullB = await page.screenshot();
      e2eContent = a;
      save('rig-e2e-content.png', a);
      save('rig-e2e-page.png', fullA);
      check('e2e: two pet screenshots 1 s apart are byte-identical', a.equals(b));
      check('e2e: two full-page screenshots 1 s apart are byte-identical', fullA.equals(fullB));
      check('e2e: every wrapper rests at the identity transform', Object.values(stateA).every((s) => /^(none|matrix\(1, 0, 0, 1, 0, 0\)) \/ 1$/.test(s)), stateA);
      const mutations = await countMutations(page, 1000);
      facts.e2eMutationsIn1s = mutations;
      check('e2e: no DOM mutation at all in 1 s', mutations.insideSvg === 0 && mutations.wrapperStyle === 0, mutations);

      const shots = { content: a };
      for (const pose of ['joyful', 'sleepy']) {
        await page.locator(testId(`spike-pose-${pose}`)).click();
        // No wait on purpose: under e2e the swap is synchronous with the tap.
        check(`e2e: label reads "Looking ${pose}" straight after the tap`, (await text(page, 'spike-pose-label')) === `Looking ${pose}`);
        const first = await petShot(page);
        await sleep(1000);
        const second = await petShot(page);
        shots[pose] = first;
        save(`rig-e2e-${pose}.png`, first);
        check(`e2e: ${pose} pose is byte-identical 1 s later`, first.equals(second));
      }
      check('e2e: the three static poses are three different pictures', !shots.content.equals(shots.joyful) && !shots.joyful.equals(shots.sleepy) && !shots.content.equals(shots.sleepy));
      await page.locator(testId('spike-pose-content')).click();
      check('e2e: swapping back to content reproduces the first screenshot exactly', (await petShot(page)).equals(shots.content));
      check('e2e: no console or page errors', errors.length === 0, errors);
      await context.close();
    }

    // ---- Normal build with prefers-reduced-motion: reduce --------------------------------------------
    {
      const { page, errors, context } = await open(browser, normal.url, { reducedMotion: 'reduce' });
      check('reduced motion: motion mode is "static-reduced-motion"', (await text(page, 'spike-motion-mode')) === 'static-reduced-motion');
      const a = await petShot(page);
      await sleep(1000);
      const b = await petShot(page);
      save('rig-reduced-content.png', a);
      check('reduced motion: two screenshots 1 s apart are byte-identical', a.equals(b));
      check('reduced motion: the static pose is the same picture as the e2e static pose', a.equals(e2eContent));
      await page.locator(testId('spike-pose-sleepy')).click();
      await page.waitForFunction(() => document.querySelector('[data-testid="spike-pose-label"]').textContent === 'Looking sleepy');
      await sleep(400);
      const c = await petShot(page);
      await sleep(1000);
      const d = await petShot(page);
      check('reduced motion: a pose swap still works and lands on a static pose', !c.equals(a) && c.equals(d));
      check('reduced motion: no console or page errors', errors.length === 0, errors);
      await context.close();
    }
  } finally {
    await browser.close();
    await normal.close();
    await e2e.close();
  }
  report.finish();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
