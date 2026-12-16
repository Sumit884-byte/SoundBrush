import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const ONBOARDED = () => {
  localStorage.setItem('soundbrush.settings.v1', JSON.stringify({ onboarded: true }));
};

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    // The deliberate failed AI health check shows up as a network error; ignore only that.
    if (m.type() === 'error' && !/api\/(health|describe)/.test(m.location().url ?? '') && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function start(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start drawing' }).click();
  await expect(page.getByRole('application', { name: /Drawing canvas/ })).toBeFocused();
}

async function canvasPoint(page: Page, x: number, y: number) {
  const box = (await page.locator('#canvas-svg').boundingBox())!;
  const size = Math.min(box.width, box.height);
  return { x: box.x + (box.width - size) / 2 + (x / 1000) * size, y: box.y + (box.height - size) / 2 + (y / 1000) * size };
}

test.describe('first screen', () => {
  test('has one primary action, reachable first, and no axe violations', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'SoundBrush' })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Start drawing' })).toBeFocused();
    await axe(page);
    expect(errors).toEqual([]);
  });

  test('first launch plays a skippable tutorial with the demo drawing', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Start drawing' }).click();
    await expect(page.locator('#tutorial-text')).toContainText('Welcome to SoundBrush');
    await expect(page.locator('#shape-list [role=option]')).toHaveCount(7);
    await page.getByRole('button', { name: 'Skip tutorial' }).click();
    await expect(page.locator('#tutorial-banner')).toBeHidden();
    await expect(page.locator('#status')).toContainText('Tutorial skipped');
  });
});

test.describe('app', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(ONBOARDED);
  });

  test('main screen and every dialog pass axe', async ({ page }) => {
    const errors = collectErrors(page);
    await start(page);
    await page.evaluate(() => document.getElementById('btn-demo')!.click());
    await expect(page.locator('#shape-list [role=option]')).toHaveCount(7);
    await axe(page);
    for (const name of ['Settings', 'Help', 'Gallery', 'Export']) {
      await page.getByRole('button', { name, exact: true }).click();
      await expect(page.locator('dialog[open]')).toBeVisible();
      await axe(page);
      await page.keyboard.press('Escape');
      await expect(page.locator('dialog[open]')).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });

  test('keyboard-only drawing, naming and undo', async ({ page }) => {
    await start(page);
    await page.keyboard.press('2'); // red
    await page.keyboard.press('Space');
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(page.locator('#shape-list [role=option]')).toHaveCount(1);
    await expect(page.locator('#status')).toContainText('red line drawing added');

    await page.keyboard.press('n');
    await expect(page.getByRole('dialog', { name: 'Name this shape' })).toBeVisible();
    await page.keyboard.type('tail');
    await page.keyboard.press('Enter');
    await expect(page.locator('#shape-list [role=option]').first()).toContainText('"tail"');
    await expect(page.getByRole('application')).toBeFocused();

    await page.keyboard.press('Control+z');
    await expect(page.locator('#shape-list [role=option]').first()).not.toContainText('tail');
    await page.keyboard.press('Control+Shift+z');
    await expect(page.locator('#shape-list [role=option]').first()).toContainText('tail');
  });

  test('pointer drawing snaps a rough circle', async ({ page, isMobile }) => {
    test.skip(isMobile, 'mouse path test runs on desktop');
    await start(page);
    await page.keyboard.press('s');
    await expect(page.getByRole('button', { name: /Snap shapes/ })).toHaveAttribute('aria-pressed', 'true');
    const pts = Array.from({ length: 41 }, (_, i) => {
      const a = (i / 40) * Math.PI * 2;
      return [500 + 200 * Math.cos(a) + Math.sin(i) * 6, 500 + 180 * Math.sin(a)];
    });
    const first = await canvasPoint(page, pts[0][0], pts[0][1]);
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    for (const [x, y] of pts) {
      const p = await canvasPoint(page, x, y);
      await page.mouse.move(p.x, p.y);
    }
    await page.mouse.up();
    await expect(page.locator('#status')).toContainText('Snapped to circle');
    await expect(page.locator('#shape-list [role=option]').first()).toContainText('circle');
  });

  test('explore mode speaks the shape under the pointer', async ({ page, isMobile }) => {
    test.skip(isMobile, 'hover exploration runs on desktop');
    await start(page);
    await page.evaluate(() => document.getElementById('btn-demo')!.click());
    await expect(page.getByRole('button', { name: /Explore/ })).toHaveAttribute('aria-pressed', 'true');
    // Sun: circle centre (790,200) radius 110 → rim at (900,200)
    const p = await canvasPoint(page, 900, 200);
    await page.mouse.move(p.x - 60, p.y - 200);
    await page.mouse.move(p.x, p.y, { steps: 5 });
    await expect(page.locator('#status')).toContainText('yellow circle, sun');
  });

  test('shape list: rename, move, delete and restore by keyboard', async ({ page }) => {
    await start(page);
    await page.evaluate(() => document.getElementById('btn-demo')!.click());
    const first = page.locator('#shape-list [role=option]').first();
    await first.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#shape-list [aria-selected=true]')).toContainText('"ground"');

    await page.keyboard.press('l');
    await page.getByRole('textbox', { name: /Name for/ }).fill('grass');
    await page.keyboard.press('Enter');
    await expect(page.locator('#shape-list [aria-selected=true]')).toContainText('"grass"');

    await page.keyboard.press('m');
    await page.getByRole('button', { name: 'Top left' }).click();
    await expect(page.locator('#status')).toContainText('Moved grass to top left');

    await page.keyboard.press('Delete');
    await expect(page.locator('#shape-list [role=option]')).toHaveCount(6);
    await page.keyboard.press('Control+z');
    await expect(page.locator('#shape-list [role=option]')).toHaveCount(7);
  });

  test('describe falls back to the built-in describer when no model runs', async ({ page }) => {
    await start(page);
    await page.evaluate(() => document.getElementById('btn-demo')!.click());
    await page.getByRole('button', { name: 'Describe my drawing' }).click();
    await expect(page.locator('#answer-text')).toContainText('7 shapes');
    await expect(page.locator('#answer-source')).toContainText('built-in describer');
  });

  test('describe uses the local model answer when available', async ({ page }) => {
    await page.route('/api/describe', (r) => r.fulfill({ json: { text: 'A house with a sun, top right.', source: 'local-model' } }));
    await start(page);
    await page.evaluate(() => document.getElementById('btn-demo')!.click());
    await page.getByRole('radio', { name: 'My question' }).check();
    await page.getByRole('textbox', { name: 'Your question' }).fill('Is the door inside the house?');
    await page.getByRole('button', { name: 'Describe my drawing' }).click();
    await expect(page.locator('#answer-text')).toHaveText('A house with a sun, top right.');
    await expect(page.locator('#answer-source')).toContainText('running on this computer');
  });

  test('tactile export contains braille and a legend', async ({ page }) => {
    await start(page);
    await page.evaluate(() => document.getElementById('btn-demo')!.click());
    await page.getByRole('button', { name: 'Export' }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download tactile SVG' }).click();
    const file = await download;
    const svg = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'));
    expect(svg).toContain('⠎⠥⠝');
    expect(svg).toContain('legend');
  });

  test('save, then reopen from gallery', async ({ page }) => {
    await start(page);
    await page.evaluate(() => document.getElementById('btn-demo')!.click());
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('textbox', { name: 'Title' }).fill('My village');
    await page.keyboard.press('Enter');
    await expect(page.locator('#status')).toContainText('Saved My village');
    await page.getByRole('button', { name: 'New drawing' }).click();
    await page.getByRole('button', { name: 'Yes, clear the canvas' }).click();
    await expect(page.locator('#shape-list [role=option]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Gallery' }).click();
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page.locator('#shape-list [role=option]')).toHaveCount(7);
  });

  test('two-finger tap toggles explore mode', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'touch gesture');
    await start(page);
    const p = await canvasPoint(page, 500, 500);
    await page.evaluate(({ x, y }) => {
      const el = document.getElementById('canvas')!;
      const ev = (type: string, id: number, dx: number) =>
        el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x + dx, clientY: y, isPrimary: id === 1, bubbles: true, button: 0 }));
      ev('pointerdown', 1, 0);
      ev('pointerdown', 2, 40);
      ev('pointerup', 1, 0);
      ev('pointerup', 2, 40);
    }, p);
    await expect(page.getByRole('button', { name: /Explore/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#shape-list [role=option]')).toHaveCount(0);
  });
});

test.describe('learn, guess, make it cool, sounds', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(ONBOARDED);
  });

  test('a built-in lesson guides, scores a traced stroke, and can use the guide shape', async ({ page, isMobile }) => {
    test.skip(isMobile, 'mouse tracing runs on desktop');
    const errors = collectErrors(page);
    await start(page);
    await page.getByRole('combobox', { name: 'What would you like to draw?' }).fill('sun');
    await page.getByRole('button', { name: 'Start lesson' }).click();
    await expect(page.locator('#lesson-progress')).toContainText('step 1 of 5', { timeout: 20000 });
    await expect(page.locator('#canvas-svg .guide')).toHaveCount(1);
    await axe(page);

    // Trace the guide circle (centre 500,500, radius 200).
    const first = await canvasPoint(page, 700, 500);
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const p = await canvasPoint(page, 500 + 200 * Math.cos(a), 500 + 200 * Math.sin(a));
      await page.mouse.move(p.x, p.y);
    }
    await page.mouse.up();
    await expect(page.locator('#lesson-progress')).toContainText('step 2 of 5', { timeout: 20000 });
    await expect(page.locator('#shape-list [role=option]').first()).toContainText('"sun"');

    await page.getByRole('button', { name: 'Use the guide shape' }).click();
    await expect(page.locator('#lesson-progress')).toContainText('step 3 of 5', { timeout: 20000 });
    await expect(page.locator('#shape-list [role=option]')).toHaveCount(2);

    await page.getByRole('button', { name: 'Stop lesson' }).click();
    await expect(page.locator('#lesson-live')).toBeHidden();
    await expect(page.locator('#canvas-svg .guide')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('an unknown subject without a model explains and suggests built-in lessons', async ({ page }) => {
    await start(page);
    await page.getByRole('combobox', { name: 'What would you like to draw?' }).fill('submarine');
    await page.getByRole('button', { name: 'Start lesson' }).click();
    await expect(page.locator('#status')).toContainText('Try one of the built-in lessons');
  });

  test('guess falls back to the built-in guesser', async ({ page }) => {
    await start(page);
    await page.evaluate(() => document.getElementById('btn-demo')!.click());
    await page.getByRole('button', { name: 'Guess what it is' }).click();
    await expect(page.locator('#answer-text')).toContainText("I think it's");
    await expect(page.locator('#answer-source')).toContainText('built-in guesser');
  });

  test('clean up, art styles, and undo', async ({ page }) => {
    await start(page);
    await page.evaluate(() => document.getElementById('btn-demo')!.click());
    await page.getByRole('button', { name: 'Clean up my sketch' }).click();
    await expect(page.locator('#status')).toContainText('joined both ends of roof to house');
    await page.getByRole('radio', { name: 'Neon' }).check();
    await expect(page.locator('#canvas')).toHaveAttribute('data-style', 'neon');
    await expect(page.locator('#status')).toContainText('Neon style');
    await axe(page);
    await page.getByRole('button', { name: /Surprise me/ }).click();
    await expect(page.locator('#canvas')).toHaveAttribute('data-style', 'storybook');
    await page.keyboard.press('Control+z');
    await expect(page.locator('#status')).toContainText('Undone');
  });

  test('every action plays the earcon its grammar promises', async ({ page }) => {
    await start(page);
    await page.evaluate(() => {
      const a = window.soundbrush!.audio;
      (window as unknown as { heard: string[] }).heard = [];
      const orig = a.earcon.bind(a);
      a.earcon = (id) => {
        (window as unknown as { heard: string[] }).heard.push(id);
        orig(id);
      };
    });
    const heard = () => page.evaluate(() => (window as unknown as { heard: string[] }).heard.splice(0));
    await page.getByRole('button', { name: 'Undo' }).focus();
    await page.keyboard.press('Control+z');
    expect(await heard()).toEqual(['blocked']);
    await page.getByRole('application').focus();
    await page.keyboard.press('e');
    expect(await heard()).toEqual(['explore-on']);
    await page.keyboard.press('e');
    expect(await heard()).toEqual(['explore-off']);
    await page.getByRole('button', { name: 'Help' }).click();
    expect(await heard()).toEqual(['dialog-open']);
    await page.keyboard.press('Escape');
    await expect.poll(heard).toEqual(['dialog-close']); // the close event lands a moment after the key
    await page.getByRole('button', { name: 'Gallery' }).click();
    expect(await heard()).toEqual(['gallery']);
    await page.getByRole('button', { name: 'Open demo drawing' }).click();
    expect(await heard()).toContain('open');
  });

  test('settings explain the voice when Kokoro is unavailable', async ({ page }) => {
    await start(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.locator('#voice-status')).toContainText('unavailable');
    await expect(page.getByRole('radio', { name: 'System voice' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Instrument sounds on buttons' })).toBeChecked();
    await axe(page);
  });

  test('no horizontal overflow on phones', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout');
    await start(page);
    await page.evaluate(() => document.getElementById('btn-demo')!.click());
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});

async function drag(page: Page, points: [number, number][]) {
  const first = await canvasPoint(page, points[0][0], points[0][1]);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const [x, y] of points.slice(1)) {
    const p = await canvasPoint(page, x, y);
    await page.mouse.move(p.x, p.y, { steps: 6 });
  }
  await page.mouse.up();
}

const shapes = (page: Page) =>
  page.evaluate(() => window.soundbrush!.scene.all.map((s) => ({ type: s.type, color: s.color, size: s.size, fill: s.fill, label: s.label })));

test.describe('everyday drawing tools', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'mouse gestures run on desktop; the phone layout is checked separately');
    await page.addInitScript(ONBOARDED);
    await start(page);
  });

  test('tools and brush sizes are radio groups with shortcuts, and pass axe', async ({ page }) => {
    await expect(page.getByRole('radiogroup', { name: 'Tool' }).getByRole('radio')).toHaveCount(7);
    await expect(page.getByRole('radio', { name: 'Pen' })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('r');
    await expect(page.getByRole('radio', { name: 'Rectangle' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#status')).toContainText('Drag from one corner');
    await page.keyboard.press(']');
    await expect(page.getByRole('radio', { name: 'Thick' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('radio', { name: 'Rectangle' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('radio', { name: 'Circle' })).toBeFocused();
    await expect(page.getByRole('radio', { name: 'Circle' })).toHaveAttribute('aria-checked', 'true');
    await axe(page);
  });

  test('line, rectangle and circle tools draw exact shapes in the brush size', async ({ page }) => {
    await page.keyboard.press('l');
    await drag(page, [[100, 100], [200, 150], [400, 120]]);
    await page.keyboard.press('r');
    await page.keyboard.press(']');
    await drag(page, [[500, 500], [800, 700]]);
    await page.keyboard.press('o');
    await page.keyboard.press('[');
    await page.keyboard.press('[');
    await drag(page, [[300, 700], [400, 700]]);
    await page.keyboard.press('o');
    await drag(page, [[600, 200], [603, 202]]); // a slip, not a circle
    await expect(page.locator('#status')).toContainText('Too small');
    expect(await shapes(page)).toEqual([
      { type: 'line', color: 'black', size: undefined, fill: undefined, label: '' },
      { type: 'rect', color: 'black', size: 'thick', fill: undefined, label: '' },
      { type: 'circle', color: 'black', size: 'thin', fill: undefined, label: '' },
    ]);
    await expect(page.locator('#layer-shapes path.shape').nth(1)).toHaveAttribute('stroke-width', '20');
  });

  test('fill colours a closed shape, explains open ones, and toggles off', async ({ page }) => {
    await page.keyboard.press('o');
    await drag(page, [[500, 500], [700, 500]]);
    await page.keyboard.press('l');
    await drag(page, [[100, 900], [400, 900]]);
    await page.keyboard.press('f');
    await page.keyboard.press('5'); // yellow
    const inside = await canvasPoint(page, 520, 520);
    await page.mouse.click(inside.x, inside.y);
    await expect(page.locator('#status')).toContainText('Filled black circle yellow');
    await expect(page.locator('#layer-shapes path.shape-fill')).toHaveCount(1);
    const onLine = await canvasPoint(page, 250, 905);
    await page.mouse.click(onLine.x, onLine.y);
    await expect(page.locator('#status')).toContainText('not closed');
    await page.mouse.click(inside.x, inside.y);
    await expect(page.locator('#status')).toContainText('Fill removed');
    await expect(page.locator('#layer-shapes path.shape-fill')).toHaveCount(0);
  });

  test('the eraser removes everything it rubs over in one undo step', async ({ page }) => {
    await drag(page, [[100, 200], [300, 200]]);
    await drag(page, [[100, 400], [300, 400]]);
    await drag(page, [[700, 700], [900, 700]]);
    await page.keyboard.press('x');
    await drag(page, [[200, 100], [200, 500]]);
    await expect(page.locator('#status')).toContainText('Erased');
    expect(await shapes(page)).toHaveLength(1);
    await page.keyboard.press('Control+z');
    expect(await shapes(page)).toHaveLength(3);
  });

  test('select, drag to move, copy, paste, duplicate, reorder and delete', async ({ page }) => {
    await page.keyboard.press('o');
    await drag(page, [[300, 300], [400, 300]]);
    await page.keyboard.press('v');
    await drag(page, [[400, 300], [800, 700]]); // grab the rim, drag down-right
    await expect(page.locator('#status')).toContainText('Moved black circle to bottom right');
    const moved = await page.evaluate(() => window.soundbrush!.scene.all[0].points[0]);
    expect(moved.x).toBeCloseTo(700, -1);

    await page.keyboard.press('Control+c');
    await expect(page.locator('#status')).toContainText('Copied');
    await page.keyboard.press('Control+v');
    await page.keyboard.press('Control+d');
    expect(await shapes(page)).toHaveLength(3);

    const ids = () => page.evaluate(() => window.soundbrush!.scene.all.map((s) => s.id));
    const before = await ids();
    await page.getByRole('button', { name: 'Send to back' }).click();
    expect((await ids())[0]).toBe(before[2]);
    await page.getByRole('application').focus();
    await page.keyboard.press('Delete');
    expect(await shapes(page)).toHaveLength(2);
    await page.keyboard.press('Control+z');
    expect(await shapes(page)).toHaveLength(3);
  });

  test('keyboard: Space works for every tool', async ({ page }) => {
    const canvas = page.getByRole('application');
    await canvas.focus();
    await page.keyboard.press('r');
    await page.keyboard.press('Space');
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await page.keyboard.press('f');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Space'); // fill acts at once
    expect(await shapes(page)).toEqual([{ type: 'rect', color: 'black', size: undefined, fill: 'black', label: '' }]);
  });

  test('a lesson step can be drawn in several strokes', async ({ page }) => {
    await page.getByRole('combobox', { name: 'What would you like to draw?' }).fill('sun');
    await page.getByRole('button', { name: 'Start lesson' }).click();
    await expect(page.locator('#lesson-progress')).toContainText('step 1 of 5', { timeout: 20000 });
    await expect(page.locator('#status')).toContainText('Step 1 of 5', { timeout: 30000 }); // wait for the step to be read out
    const arc = (from: number, to: number) =>
      Array.from({ length: 21 }, (_, i) => {
        const a = from + ((to - from) * i) / 20;
        return [500 + 200 * Math.cos(a), 500 + 200 * Math.sin(a)] as [number, number];
      });
    await drag(page, arc(Math.PI, 2 * Math.PI)); // top half
    await expect(page.locator('#status')).toContainText('Good.');
    await expect(page.locator('#lesson-progress')).toContainText('step 1 of 5');
    await drag(page, arc(0, Math.PI)); // bottom half
    await expect(page.locator('#lesson-progress')).toContainText('step 2 of 5', { timeout: 20000 });
    expect(await shapes(page)).toHaveLength(2);
  });
});
