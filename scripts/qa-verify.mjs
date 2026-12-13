#!/usr/bin/env node
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { PNG } from 'pngjs';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'artifacts', 'qa');
const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const SKIP_BUILD = process.argv.includes('--skip-build');

fs.mkdirSync(OUT_DIR, { recursive: true });

function analyzePng(filePath) {
  const buf = fs.readFileSync(filePath);
  const png = PNG.sync.read(buf);
  const { width, height, data } = png;
  const totalPixels = width * height;
  let sum = 0;
  let sumSq = 0;
  let nonBlack = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sum += lum;
    sumSq += lum * lum;
    if (lum > 10) nonBlack++;
  }
  const mean = sum / totalPixels;
  const variance = Math.max(0, sumSq / totalPixels - mean * mean);
  const stdDev = Math.sqrt(variance);
  const nonBlackRatio = nonBlack / totalPixels;
  return {
    width,
    height,
    bytes: buf.length,
    meanLuminance: Number(mean.toFixed(2)),
    stdDev: Number(stdDev.toFixed(2)),
    nonBlackRatio: Number(nonBlackRatio.toFixed(4)),
    isBlank: mean < 3.0 || stdDev < 2.0,
  };
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server at ${url} did not start within ${timeoutMs}ms`);
}

async function waitForHooks(page, timeoutMs = 30000) {
  await page.waitForFunction(
    () => Boolean(window.__THREE_GAME_TEST_HOOKS__ && window.__THREE_GAME_DIAGNOSTICS__),
    { timeout: timeoutMs },
  );
}

async function setStateAndWait(page, stateName, extraWaitMs = 1400) {
  await page.evaluate(async (name) => {
    await window.__THREE_GAME_TEST_HOOKS__.setState(name);
  }, stateName);
  // Let SwiftShader render at least 3 fresh animation frames
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      }),
  );
  if (extraWaitMs > 0) await page.waitForTimeout(extraWaitMs);
}

function getDiagnostics(page) {
  return page.evaluate(() => {
    const d = window.__THREE_GAME_DIAGNOSTICS__;
    if (!d) return null;
    const s = d.state;
    return {
      phase: s.phase,
      chapterId: s.chapterId,
      fps: s.fps,
      qualityTier: s.qualityTier,
      activeEntities: s.activeEntities,
      vfxDrawCalls: s.vfxDrawCalls,
      playerPos: { ...s.playerPos },
      cameraPos: { ...s.cameraPos },
      loadedGlbs: [...s.loadedGlbs],
      calls: d.renderer?.render?.calls ?? null,
      triangles: d.renderer?.render?.triangles ?? null,
    };
  });
}

async function capture(page, fileName, meta = {}) {
  const fullPath = path.join(OUT_DIR, fileName);
  await page.screenshot({ path: fullPath, animations: 'allow' });
  const stats = analyzePng(fullPath);
  const diag = await getDiagnostics(page).catch(() => null);
  const status = stats.isBlank ? 'BLANK' : 'OK';
  console.log(
    `[SHOT] ${fileName.padEnd(32)} ${status.padEnd(5)} ${stats.width}x${stats.height} ` +
      `lum=${String(stats.meanLuminance).padStart(6)} std=${String(stats.stdDev).padStart(5)} ` +
      `nonBlk=${(stats.nonBlackRatio * 100).toFixed(1)}% glbs=${diag?.loadedGlbs?.length ?? 0}`,
  );
  return { fileName, path: fullPath, ...stats, diagnostics: diag, ...meta };
}

async function main() {
  if (!SKIP_BUILD) {
    console.log('[QA] Running npm run build...');
    execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
  } else {
    console.log('[QA] Skipping build (--skip-build).');
  }

  console.log(`[QA] Starting vite preview on ${BASE_URL}...`);
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLogs = '';
  server.stdout.on('data', (d) => (serverLogs += d.toString()));
  server.stderr.on('data', (d) => (serverLogs += d.toString()));

  let browser;
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  const captures = [];
  const playtest = {
    dialogueStartText: null,
    dialogueNextText: null,
    dialogueAdvanced: false,
    chapterSelectOpened: false,
    codexOpened: false,
    garrisonEnteredViaUi: false,
    garrisonPosBefore: null,
    garrisonPosAfter: null,
    garrisonMovedDistance: 0,
    garrisonMoved: false,
  };

  try {
    await waitForServer(BASE_URL, 25000);
    console.log('[QA] Preview server is up.');

    const chromePath = fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;
    browser = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--enable-unsafe-swiftshader',
        '--no-sandbox',
        '--disable-dev-shm-usage',
      ],
    });

    const attachListeners = (page, label) => {
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const loc = msg.location()?.url ?? '';
          consoleErrors.push({ context: label, text: msg.text(), url: loc });
          console.error(`[CONSOLE ERROR][${label}] ${msg.text()} ${loc ? `(${loc})` : ''}`);
        }
      });
      page.on('pageerror', (err) => {
        pageErrors.push({ context: label, message: err.message });
        console.error(`[PAGE ERROR][${label}] ${err.message}`);
      });
      page.on('response', (res) => {
        if (res.status() >= 400) {
          httpErrors.push({ context: label, status: res.status(), url: res.url() });
          console.error(`[HTTP ${res.status()}][${label}] ${res.url()}`);
        }
      });
    };

    // ================= DESKTOP 1280x720 =================
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await desktopCtx.newPage();
    attachListeners(page, 'desktop');

    console.log('[QA] Loading desktop page...');
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForHooks(page, 45000);
    await page.waitForTimeout(2500);

    // 01 Title Screen
    captures.push(await capture(page, '01_title_screen.png', { state: 'title' }));

    // 02 Chapter Select (real UI click)
    const chaptersBtn = page.locator('[data-testid="open-chapters-btn"]');
    await chaptersBtn.click();
    await page.waitForSelector('[data-testid="chapter-select-modal"]', { timeout: 5000 });
    await page.waitForTimeout(600);
    playtest.chapterSelectOpened = true;
    captures.push(await capture(page, '02_chapter_select.png', { state: 'chapter-select' }));
    await setStateAndWait(page, 'title', 400);

    // 03 Codex (via real click, verify visible)
    const codexBtn = page.locator('[data-testid="open-codex-btn"]');
    if (await codexBtn.isVisible().catch(() => false)) {
      await codexBtn.click();
    } else {
      await setStateAndWait(page, 'codex', 600);
    }
    await page.waitForSelector('[data-testid="codex-modal"]', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(700);
    playtest.codexOpened = await page.locator('[data-testid="codex-modal"]').isVisible().catch(() => false);
    captures.push(await capture(page, '03_codex.png', { state: 'codex' }));
    await setStateAndWait(page, 'title', 400);

    // Playtest 1: Real click "Begin Act I Story" + Space dialogue advance
    try {
      console.log('[QA] Playtest 1: Clicking Begin Act I Story...');
      const beginBtn = page.locator('[data-testid="begin-story-btn"]');
      await beginBtn.click();
      await page.waitForSelector('[data-testid="dialogue-overlay"]', { timeout: 30000 });
      await page.waitForTimeout(1800);
      const dialogueTextEl = page.locator('[data-testid="dialogue-text"]');
      const raw1 = (await dialogueTextEl.innerText()).trim();
      playtest.dialogueStartText = raw1;
      console.log(`[PLAYTEST] Dialogue line 1: "${raw1}"`);
      await page.keyboard.press('Space');
      await page.waitForTimeout(450);
      await page.keyboard.press('Space');
      await page.waitForTimeout(900);
      const raw2 = (await dialogueTextEl.innerText()).trim();
      playtest.dialogueNextText = raw2;
      playtest.dialogueAdvanced = Boolean(raw1 && raw2 && raw1 !== raw2);
      console.log(`[PLAYTEST] Dialogue line 2: "${raw2}" (advanced=${playtest.dialogueAdvanced})`);
    } catch (err) {
      playtest.dialogueError = String(err.message || err);
      console.error('[PLAYTEST] Playtest 1 FAILED:', playtest.dialogueError);
    }

    // 04 Scene 1A Feast (canonical QA state)
    await setStateAndWait(page, 'scene-1a-feast', 1600);
    captures.push(await capture(page, '04_scene1a_feast.png', { state: 'scene-1a-feast' }));

    // 05 Scene 1A Hallway / Almirah
    await setStateAndWait(page, 'scene-1a-hallway', 1600);
    captures.push(await capture(page, '05_scene1a_hallway_almirah.png', { state: 'scene-1a-hallway' }));

    // 06 Scene 1B Rubble & Armored Railway Cannons
    await setStateAndWait(page, 'scene-1b-rubble', 1800);
    captures.push(await capture(page, '06_scene1b_rubble_cannons.png', { state: 'scene-1b-rubble' }));

    // 07 Scene 1B Knife Defiance QTE
    await setStateAndWait(page, 'scene-1b-qte', 1500);
    captures.push(await capture(page, '07_scene1b_knife_qte.png', { state: 'scene-1b-qte' }));

    // 08 Scene 2 Armored Train interior
    await setStateAndWait(page, 'scene-2-train', 1800);
    captures.push(await capture(page, '08_scene2_armored_train.png', { state: 'scene-2-train' }));

    // 09 Scene 3 Garrison Flight
    await setStateAndWait(page, 'scene-3-training', 1800);
    captures.push(await capture(page, '09_scene3_garrison_flight.png', { state: 'scene-3-training' }));

    // 10 Scene 3 Colossus Breach
    await setStateAndWait(page, 'scene-3-combat', 1800);
    captures.push(await capture(page, '10_scene3_colossus_breach.png', { state: 'scene-3-combat' }));

    // Playtest 2: Return to Title -> Open Chapter Select -> Deploy Scene 3 -> Drive Real Inputs
    console.log('[QA] Playtest 2: Chapter Select -> Scene 3 Garrison Yard -> Real inputs...');
    await setStateAndWait(page, 'title', 900);
    await page.locator('[data-testid="open-chapters-btn"]').click();
    await page.waitForSelector('[data-testid="chapter-select-modal"]', { timeout: 5000 });
    await page.waitForTimeout(300);
    const deployS3 = page.locator('[data-testid="deploy-chapter-scene_3_garrison_yard"]');
    if ((await deployS3.count()) > 0) {
      await deployS3.click();
      playtest.garrisonEnteredViaUi = true;
    } else {
      const cardS3 = page.locator('[data-testid="chapter-card-scene_3_garrison_yard"]');
      if ((await cardS3.count()) > 0) {
        await cardS3.click();
        await page.waitForTimeout(250);
        await page.locator('[data-testid="deploy-chapter-scene_3_garrison_yard"]').click().catch(() => {});
        playtest.garrisonEnteredViaUi = true;
      } else {
        await setStateAndWait(page, 'scene-3-training', 1000);
      }
    }
    await page.waitForTimeout(2600);
    const beforeDiag = await getDiagnostics(page);
    playtest.garrisonPosBefore = beforeDiag?.playerPos ?? null;

    // Drive real keyboard & mouse inputs across multiple rendered frames
    const waitFrames = (n) =>
      page.evaluate(
        (count) =>
          new Promise((resolve) => {
            let i = 0;
            const step = () => {
              if (++i >= count) resolve();
              else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }),
        n,
      );
    await page.keyboard.down('KeyW');
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.press('KeyQ');
    await waitFrames(8);
    await page.keyboard.press('Space');
    await waitFrames(8);
    await page.keyboard.press('KeyE');
    await page.mouse.move(640, 360);
    await page.mouse.click(640, 360);
    await waitFrames(8);
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    await waitFrames(3);

    const afterDiag = await getDiagnostics(page);
    playtest.garrisonPosAfter = afterDiag?.playerPos ?? null;
    if (playtest.garrisonPosBefore && playtest.garrisonPosAfter) {
      const dx = playtest.garrisonPosAfter.x - playtest.garrisonPosBefore.x;
      const dy = playtest.garrisonPosAfter.y - playtest.garrisonPosBefore.y;
      const dz = playtest.garrisonPosAfter.z - playtest.garrisonPosBefore.z;
      playtest.garrisonMovedDistance = Number(Math.hypot(dx, dy, dz).toFixed(3));
      playtest.garrisonMoved = playtest.garrisonMovedDistance > 0.05;
    }
    console.log(
      `[PLAYTEST] Garrison input test: moved=${playtest.garrisonMoved} dist=${playtest.garrisonMovedDistance}m ` +
        `before=${JSON.stringify(playtest.garrisonPosBefore)} after=${JSON.stringify(playtest.garrisonPosAfter)}`,
    );

    await desktopCtx.close();

    // ================= MOBILE 390x844 =================
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const mPage = await mobileCtx.newPage();
    attachListeners(mPage, 'mobile');

    console.log('[QA] Loading mobile page (390x844)...');
    await mPage.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForHooks(mPage, 45000);
    await mPage.waitForTimeout(2200);

    // 11 Mobile Title
    captures.push(await capture(mPage, '11_mobile_title.png', { state: 'title-mobile', viewport: '390x844' }));

    // 12 Mobile Garrison
    await setStateAndWait(mPage, 'scene-3-training', 1800);
    captures.push(await capture(mPage, '12_mobile_garrison.png', { state: 'scene-3-training-mobile', viewport: '390x844' }));

    await mobileCtx.close();
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    if (!server.killed) server.kill('SIGKILL');
  }

  const blankShots = captures.filter((c) => c.isBlank);
  const report = {
    timestamp: new Date().toISOString(),
    consoleErrors,
    pageErrors,
    httpErrors,
    blankShots: blankShots.map((b) => b.fileName),
    playtest,
    captures,
    summary: {
      totalShots: captures.length,
      blankCount: blankShots.length,
      consoleErrorCount: consoleErrors.length,
      pageErrorCount: pageErrors.length,
      httpErrorCount: httpErrors.length,
      pass:
        blankShots.length === 0 &&
        consoleErrors.length === 0 &&
        pageErrors.length === 0 &&
        httpErrors.length === 0 &&
        playtest.dialogueAdvanced,
    },
  };

  const reportPath = path.join(OUT_DIR, 'qa-report.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`\n[QA] Report written to ${reportPath}`);
  console.log('[QA] SUMMARY:', JSON.stringify(report.summary));

  if (!report.summary.pass) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[QA] FATAL:', err);
  process.exit(1);
});
