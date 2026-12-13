#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { PNG } from 'pngjs';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'artifacts', 'qa');
const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}/`;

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
    const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    sum += lum;
    sumSq += lum * lum;
    if (lum > 10) nonBlack++;
  }
  const mean = sum / totalPixels;
  const stdDev = Math.sqrt(Math.max(0, sumSq / totalPixels - mean * mean));
  return {
    width,
    height,
    meanLuminance: Number(mean.toFixed(2)),
    stdDev: Number(stdDev.toFixed(2)),
    nonBlackRatio: Number((nonBlack / totalPixels).toFixed(4)),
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

async function waitFrames(page, n = 4) {
  await page.evaluate(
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
}

function getDiag(page) {
  return page.evaluate(() => {
    const s = window.__THREE_GAME_DIAGNOSTICS__?.state;
    return s
      ? {
          phase: s.phase,
          chapterId: s.chapterId,
          playerPos: { ...s.playerPos },
          loadedGlbs: s.loadedGlbs.length,
        }
      : null;
  });
}

async function main() {
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let browser;
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];

  try {
    await waitForServer(BASE_URL);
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

    const attach = (page, label) => {
      page.on('console', (m) => {
        if (m.type() === 'error') {
          consoleErrors.push({ label, text: m.text() });
          console.error(`[CONSOLE ERROR][${label}] ${m.text()}`);
        }
      });
      page.on('pageerror', (e) => {
        pageErrors.push({ label, message: e.message });
        console.error(`[PAGE ERROR][${label}] ${e.message}`);
      });
      page.on('response', (r) => {
        if (r.status() >= 400) {
          httpErrors.push({ label, status: r.status(), url: r.url() });
          console.error(`[HTTP ${r.status()}][${label}] ${r.url()}`);
        }
      });
    };

    // 1. Desktop: Chapter Select + Scene 3 WASD playtest
    const dCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await dCtx.newPage();
    attach(page, 'desktop');
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForHooks(page, 45000);
    await page.waitForTimeout(1800);

    await page.locator('[data-testid="open-chapters-btn"]').click();
    await page.waitForSelector('[data-testid="chapter-select-modal"]', { timeout: 5000 });
    await page.waitForTimeout(500);
    const chPath = path.join(OUT_DIR, '02_chapter_select.png');
    await page.screenshot({ path: chPath, animations: 'allow' });
    const chStats = analyzePng(chPath);
    console.log(`[SHOT] 02_chapter_select.png ${chStats.isBlank ? 'BLANK' : 'OK'} lum=${chStats.meanLuminance} std=${chStats.stdDev}`);

    // Deploy Scene 3 Garrison Yard
    const deployBtn = page.locator('[data-testid="deploy-chapter-scene_3_garrison_yard"]');
    await deployBtn.click();
    await page.waitForTimeout(3000);

    // Check phase; if in cutscene/dialogue, skip it cleanly
    let dStart = await getDiag(page);
    console.log('[PLAYTEST2] Initial Scene 3 diag:', JSON.stringify(dStart));
    for (let attempt = 0; attempt < 5; attempt++) {
      dStart = await getDiag(page);
      if (dStart?.phase === 'playing') break;
      const skipBtn = page.locator('[data-testid="skip-scene-btn"]');
      if (await skipBtn.isVisible().catch(() => false)) {
        await skipBtn.click();
        await page.waitForTimeout(1000);
      } else {
        await page.keyboard.press('Space');
        await page.waitForTimeout(600);
      }
      await waitFrames(page, 4);
    }

    const before = await getDiag(page);
    console.log('[PLAYTEST2] Before input:', JSON.stringify(before));

    await page.keyboard.down('KeyW');
    await page.keyboard.down('ShiftLeft');
    await waitFrames(page, 18);
    await page.keyboard.press('Space');
    await waitFrames(page, 12);
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    await waitFrames(page, 4);

    const after = await getDiag(page);
    console.log('[PLAYTEST2] After input: ', JSON.stringify(after));

    let dist = 0;
    if (before?.playerPos && after?.playerPos) {
      dist = Number(
        Math.hypot(
          after.playerPos.x - before.playerPos.x,
          after.playerPos.y - before.playerPos.y,
          after.playerPos.z - before.playerPos.z,
        ).toFixed(3),
      );
    }
    const moved = dist > 0.1;
    console.log(`[PLAYTEST2] moved=${moved} dist=${dist}m`);
    await dCtx.close();

    // 2. Mobile 390x844: Garrison HUD
    const mCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const mPage = await mCtx.newPage();
    attach(mPage, 'mobile');
    await mPage.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForHooks(mPage, 45000);
    await mPage.evaluate(async () => {
      await window.__THREE_GAME_TEST_HOOKS__.setState('scene-3-training');
    });
    await waitFrames(mPage, 4);
    await mPage.waitForTimeout(1500);
    const mPath = path.join(OUT_DIR, '12_mobile_garrison.png');
    await mPage.screenshot({ path: mPath, animations: 'allow' });
    const mStats = analyzePng(mPath);
    console.log(`[SHOT] 12_mobile_garrison.png ${mStats.isBlank ? 'BLANK' : 'OK'} lum=${mStats.meanLuminance} std=${mStats.stdDev}`);
    await mCtx.close();

    const pass =
      consoleErrors.length === 0 &&
      pageErrors.length === 0 &&
      httpErrors.length === 0 &&
      !chStats.isBlank &&
      !mStats.isBlank &&
      moved;
    console.log(
      '[FINAL CHECK] SUMMARY:',
      JSON.stringify({
        consoleErrorCount: consoleErrors.length,
        pageErrorCount: pageErrors.length,
        httpErrorCount: httpErrors.length,
        playtest2Moved: moved,
        playtest2Dist: dist,
        pass,
      }),
    );
    if (!pass) process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    if (!server.killed) server.kill('SIGKILL');
  }
}

main().catch((e) => {
  console.error('[FINAL CHECK] FATAL:', e);
  process.exit(1);
});
