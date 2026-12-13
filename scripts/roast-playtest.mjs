#!/usr/bin/env node
/**
 * Brutal Full-Game Roast Playtest for IRON RAILS OF KRITO — Ashen Vow: Act I.
 * Plays through Title, Scene 1A (incl. knife_hide & 41% hallway stuck bug),
 * Scene 1B (incl. knife_defiance_qte), Scene 2 (incl. check_skirt_empty),
 * Scene 3 (incl. SKIP SCENE -> victory bug & live Gas Rig gameplay), and Mobile (390x844)
 * using REAL clicks and REAL keyboard inputs (ZERO setState hacks).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'artifacts', 'roast');
const PORT = 4179;
const BASE_URL = `http://127.0.0.1:${PORT}/`;

fs.mkdirSync(OUT_DIR, { recursive: true });

const report = {
  startedAt: new Date().toISOString(),
  consoleErrors: [],
  pageErrors: [],
  failedRequests: [],
  domAudits: {},
  hallwaySprintTelemetry: [],
  scene1AFindings: {},
  scene1BFindings: {},
  scene2Findings: {},
  scene3SkipBug: {},
  scene3GameplayTelemetry: {},
  mobileAudits: {},
  screenshots: [],
};

async function isServerUp(url) {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isServerUp(url)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server at ${url} did not start within ${timeoutMs}ms`);
}

async function waitForGameReady(page, timeoutMs = 45000) {
  await page.waitForFunction(
    () => Boolean(window.__THREE_GAME_DIAGNOSTICS__?.state),
    undefined,
    { timeout: timeoutMs },
  );
}

async function getState(page) {
  return page.evaluate(() => {
    const s = window.__THREE_GAME_DIAGNOSTICS__?.state;
    if (!s) return null;
    return {
      phase: s.phase,
      chapterId: s.chapterId,
      playerPos: { ...s.playerPos },
      speedMs: s.speedMs,
      hasGasRig: s.hasGasRig,
      hasBlades: s.hasBlades,
      loadedGlbs: s.loadedGlbs?.length ?? 0,
      objective: document.querySelector('[data-testid="hud-objective"]')?.textContent?.trim() ?? null,
      dialogueText: document.querySelector('[data-testid="dialogue-text"]')?.textContent?.trim() ?? null,
      beat: document.querySelector('[data-testid="interactive-beat-overlay"]')?.getAttribute('data-beat') ?? null,
      beatText: document.querySelector('[data-testid="interactive-beat-overlay"]')?.textContent?.trim()?.slice(0, 120) ?? null,
      hasSkipBtn: Boolean(document.querySelector('[data-testid="skip-scene-btn"]')),
    };
  });
}

async function snap(page, filename, note = '') {
  const fullPath = path.join(OUT_DIR, filename);
  await page.screenshot({ path: fullPath, animations: 'disabled', timeout: 45000 });
  report.screenshots.push({ filename, note });
  console.log(`[SNAP] ${filename}${note ? ` — ${note}` : ''}`);
}

async function auditHudOverlaps(page, label) {
  const audit = await page.evaluate(() => {
    const rectOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
      };
    };
    const intersects = (a, b) =>
      Boolean(a && b && a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y);

    const objEl = document.querySelector('[data-testid="hud-objective"]')?.parentElement;
    const beatPanel =
      document.querySelector('[data-testid="interactive-beat-overlay"] .iron-panel') ||
      document.querySelector('[data-testid="interactive-beat-overlay"] > div');
    const dialoguePanel = document.querySelector('[data-testid="dialogue-overlay"] [role="button"]');
    const bannerEl = document.querySelector('[data-testid="scene-banner"]');
    const bossBar = document.querySelector('[data-testid="boss-health-bar"]');
    const skipBtn = document.querySelector('[data-testid="skip-scene-btn"]');
    const pauseBtn = document.querySelector('[data-testid="hud-pause-btn"]');

    const topRightEls = [];
    document.querySelectorAll('div, span, button').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 10 && r.height > 10 && r.left > window.innerWidth * 0.55 && r.top < 140) {
        const txt = el.textContent?.trim() || '';
        const bg = getComputedStyle(el).backgroundColor;
        if (el.tagName === 'BUTTON' || (bg !== 'rgba(0, 0, 0, 0)' && el.children.length <= 2)) {
          topRightEls.push({
            tag: el.tagName,
            text: txt.slice(0, 40),
            ariaLabel: el.getAttribute('aria-label') || '',
            rect: rectOf(el),
          });
        }
      }
    });

    const objRect = rectOf(objEl);
    const beatRect = rectOf(beatPanel);
    const bannerRect = rectOf(bannerEl);
    const bossRect = rectOf(bossBar);
    const skipRect = rectOf(skipBtn);
    const pauseRect = rectOf(pauseBtn);

    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      objRect,
      beatRect,
      bannerRect,
      bossRect,
      skipRect,
      pauseRect,
      dialogueRect: rectOf(dialoguePanel),
      overlaps: {
        beatVsObjective: intersects(beatRect, objRect),
        bannerVsObjective: intersects(bannerRect, objRect),
        beatVsBanner: intersects(beatRect, bannerRect),
        skipVsPause: intersects(skipRect, pauseRect),
      },
      topRightEls,
    };
  });
  report.domAudits[label] = audit;
  return audit;
}

async function advanceOneLine(page) {
  const before = await getState(page);
  if (!before?.dialogueText) {
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    return;
  }
  await page.keyboard.press('Space');
  const deadline = Date.now() + 7000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(350);
    await page.keyboard.press('Space');
    const now = await getState(page);
    if (!now) break;
    if (now.beat !== before.beat || now.chapterId !== before.chapterId) break;
    if (!now.dialogueText) break;
    if (now.dialogueText.slice(0, 18) !== before.dialogueText.slice(0, 18)) break;
  }
}

async function launchChapterViaUrlOrMenu(page, chapterId, baseUrl) {
  // Use Pause -> Chapter Select -> Launch Scene (real UI clicks!)
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(500);
  let chapBtn = page.locator('button', { hasText: /chapter/i }).first();
  if (!(await chapBtn.isVisible().catch(() => false))) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
  chapBtn = page.locator('button', { hasText: /chapter/i }).first();
  if (await chapBtn.isVisible().catch(() => false)) {
    await chapBtn.click({ force: true });
    await page.waitForSelector('[data-testid="chapter-select-modal"]', { timeout: 10000 });
    await page.waitForTimeout(300);
    await page
      .locator(`[data-testid="chapter-card-${chapterId}"] button`, { hasText: /launch/i })
      .first()
      .click({ force: true });
  } else {
    // Fallback: reload to Title and open Chapter Select
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await waitForGameReady(page);
    await page.waitForTimeout(600);
    await page.locator('[data-testid="open-chapters-btn"]').click({ force: true });
    await page.waitForSelector('[data-testid="chapter-select-modal"]', { timeout: 10000 });
    await page.waitForTimeout(300);
    await page
      .locator(`[data-testid="chapter-card-${chapterId}"] button`, { hasText: /launch/i })
      .first()
      .click({ force: true });
  }

  await page.waitForFunction(
    (cid) =>
      window.__THREE_GAME_DIAGNOSTICS__?.state?.chapterId === cid &&
      window.__THREE_GAME_DIAGNOSTICS__?.state?.phase !== 'loading' &&
      window.__THREE_GAME_DIAGNOSTICS__?.state?.phase !== 'title',
    chapterId,
    { timeout: 60000 },
  );
  await page.waitForTimeout(900);
}

async function main() {
  let activeBaseUrl = 'http://127.0.0.1:4173/';
  let server = null;
  if (await isServerUp(activeBaseUrl)) {
    console.log('Reusing running preview server at', activeBaseUrl);
  } else {
    activeBaseUrl = BASE_URL;
    console.log('Starting Vite preview server...');
    server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--bypass-lock'], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stderr.on('data', (d) => {
      const s = d.toString().trim();
      if (s) console.error('[vite]', s);
    });
    await waitForServer(activeBaseUrl);
    console.log('Preview server ready at', activeBaseUrl);
  }

  let browser;
  try {
    const chromePath = fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;
    browser = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--no-sandbox',
        '--disable-dev-shm-usage',
      ],
    });

    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        report.consoleErrors.push(msg.text());
        console.error('[CONSOLE ERR]', msg.text());
      }
    });
    page.on('pageerror', (err) => {
      report.pageErrors.push(String(err));
      console.error('[PAGE ERR]', String(err));
    });
    page.on('requestfailed', (req) =>
      report.failedRequests.push({ url: req.url(), reason: req.failure()?.errorText || 'failed' }),
    );

    // ── 1. TITLE SCREEN + SWITCH TO LOW QUALITY ─────────────────────────────
    console.log('\n=== 1. TITLE SCREEN ===');
    await page.goto(activeBaseUrl, { waitUntil: 'domcontentloaded' });
    await waitForGameReady(page);
    await page.waitForTimeout(800);
    await snap(page, '01_title_screen_newui.png', 'Title Screen (post ui-overhaul)');
    await auditHudOverlaps(page, 'title_screen');

    // Switch quality to LOW via Settings modal so SwiftShader renders fast
    await page.locator('[data-testid="open-settings-btn"]').click({ force: true });
    await page.waitForSelector('[data-testid="settings-modal"]', { state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);
    await page.locator('[data-testid="settings-modal"] button', { hasText: /^LOW/i }).first().click({ force: true });
    await page.waitForTimeout(200);
    await page.locator('[data-testid="settings-modal"] button:has-text("Done"), [data-testid="settings-modal"] button:has-text("Close")').first().click({ force: true });
    await page.waitForSelector('[data-testid="begin-story-btn"]', { state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);
    console.log('[PERF] Switched quality tier to LOW');

    // ── 2. SCENE 1A — VILLAGE KRITO (THE LAST MEAL) ─────────────────────────
    console.log('\n=== 2. SCENE 1A — FULL PLAYTHROUGH ===');
    try {
      await page.locator('[data-testid="begin-story-btn"]').click({ force: true });
      await page.waitForFunction(
        () =>
          window.__THREE_GAME_DIAGNOSTICS__?.state?.chapterId === 'scene_1a_krito_feast' &&
          window.__THREE_GAME_DIAGNOSTICS__?.state?.phase !== 'loading' &&
          window.__THREE_GAME_DIAGNOSTICS__?.state?.phase !== 'title',
        undefined,
        { timeout: 60000 },
      );
      await page.waitForTimeout(900);
      await snap(page, '07_scene1a_feast_newui.png', 'Scene 1A opening feast dialogue');
      await auditHudOverlaps(page, 'scene1a_dialogue');

      let linesAdvanced1A = 0;
      let knifeHidePlayed = false;
      let stampedeSnapped = false;
      let hallwayReached = false;

      for (let step = 0; step < 40; step++) {
        const st = await getState(page);
        if (!st) break;
        console.log(`[1A step ${step}] phase=${st.phase} beat=${st.beat} dlg=${(st.dialogueText || '').slice(0, 42)}`);

        if (st.beat === 'knife_hide') {
          if (!knifeHidePlayed) {
            await page.waitForTimeout(300);
            await snap(page, '08_scene1a_knife_hide.png', 'Scene 1A knife_hide interactive beat');
            await auditHudOverlaps(page, 'scene1a_knife_hide');
          }
          const qteBtn = page.locator('[data-testid="qte-action-btn"]').first();
          if (await qteBtn.isVisible().catch(() => false)) {
            await qteBtn.click({ force: true });
          } else {
            await page.keyboard.press('KeyE');
          }
          await page.waitForFunction(
            () => document.querySelector('[data-testid="interactive-beat-overlay"]')?.getAttribute('data-beat') !== 'knife_hide',
            undefined,
            { timeout: 20000 },
          ).catch(() => {});
          await page.waitForTimeout(350);
          knifeHidePlayed = true;
          continue;
        }

        if (st.beat === 'hallway_escape') {
          hallwayReached = true;
          console.log('[1A] Reached hallway_escape!');
          break;
        }

        if (st.dialogueText && /titan|window|run|hallway|shatter|tremor|outside|coming/i.test(st.dialogueText) && !stampedeSnapped) {
          await page.waitForTimeout(350);
          await snap(page, '09_scene1a_stampede_window.png', `Scene 1A stampede/window: ${st.dialogueText.slice(0, 50)}`);
          stampedeSnapped = true;
        }

        await advanceOneLine(page);
        linesAdvanced1A++;
      }

      report.scene1AFindings = { linesAdvanced: linesAdvanced1A, knifeHidePlayed, hallwayReached };

      if (hallwayReached) {
        await page.waitForTimeout(450);
        await snap(page, '10_scene1a_hallway_start.png', 'Scene 1A hallway sprint start');
        const hallwayAudit = await auditHudOverlaps(page, 'scene1a_hallway_start');
        console.log('[1A] Hallway HUD overlaps:', JSON.stringify(hallwayAudit.overlaps));

        // Hold W + Shift for 4.2s
        console.log('[1A] Holding W + Shift...');
        await page.keyboard.down('KeyW');
        await page.keyboard.down('ShiftLeft');
        for (let i = 0; i < 7; i++) {
          await page.waitForTimeout(600);
          const st = await getState(page);
          report.hallwaySprintTelemetry.push({ tMs: (i + 1) * 600, keys: 'W+Shift', pos: st?.playerPos, beat: st?.beat, beatText: st?.beatText });
          console.log(`[1A sprint ${i + 1}] z=${st?.playerPos?.z?.toFixed(2)} x=${st?.playerPos?.x?.toFixed(2)} beat=${st?.beat} txt=${(st?.beatText || '').slice(0, 48)}`);
          if (st?.beat && st.beat !== 'hallway_escape') break;
        }

        // Dodge LEFT (A) while holding W + Shift
        console.log('[1A] Holding W + Shift + A (dodge left)...');
        await page.keyboard.down('KeyA');
        for (let i = 0; i < 4; i++) {
          await page.waitForTimeout(600);
          const st = await getState(page);
          report.hallwaySprintTelemetry.push({ tMs: 4200 + (i + 1) * 600, keys: 'W+Shift+A', pos: st?.playerPos, beat: st?.beat, beatText: st?.beatText });
          console.log(`[1A dodge L ${i + 1}] z=${st?.playerPos?.z?.toFixed(2)} x=${st?.playerPos?.x?.toFixed(2)} beat=${st?.beat}`);
          if (st?.beat && st.beat !== 'hallway_escape') break;
        }
        await page.keyboard.up('KeyA');

        // Dodge RIGHT (D) + Space while holding W + Shift
        console.log('[1A] Holding W + Shift + D + Space...');
        await page.keyboard.down('KeyD');
        for (let i = 0; i < 4; i++) {
          await page.keyboard.press('Space');
          await page.waitForTimeout(600);
          const st = await getState(page);
          report.hallwaySprintTelemetry.push({ tMs: 6600 + (i + 1) * 600, keys: 'W+Shift+D+Space', pos: st?.playerPos, beat: st?.beat, beatText: st?.beatText });
          console.log(`[1A dodge R ${i + 1}] z=${st?.playerPos?.z?.toFixed(2)} x=${st?.playerPos?.x?.toFixed(2)} beat=${st?.beat}`);
          if (st?.beat && st.beat !== 'hallway_escape') break;
        }
        await page.keyboard.up('KeyD');
        await page.keyboard.up('ShiftLeft');
        await page.keyboard.up('KeyW');

        const stuckState = await getState(page);
        report.scene1AFindings.afterSprintState = stuckState;
        await snap(page, '11_scene1a_hallway_stuck_41pct.png', `Hallway AFTER sprint+dodge — z=${stuckState?.playerPos?.z?.toFixed(2)} beat=${stuckState?.beat}`);
      }
    } catch (e) {
      console.error('[1A ERROR]', e.message);
      report.scene1AFindings.error = e.message;
    }

    // ── 3. SCENE 1B — RAILWAY CANNONS & RUBBLE ──────────────────────────────
    console.log('\n=== 3. SCENE 1B — FULL PLAYTHROUGH ===');
    let transitionedToScene2 = false;
    try {
      await launchChapterViaUrlOrMenu(page, 'scene_1b_railway_rubble', activeBaseUrl);
      await snap(page, '13_scene1b_barrage_almirah.png', 'Scene 1B opening barrage / almirah');

      let qte1BPlayed = false;
      let generalSnapped = false;
      let soldierSnapped = false;

      for (let step = 0; step < 30; step++) {
        const st = await getState(page);
        if (!st) break;
        console.log(`[1B step ${step}] ch=${st.chapterId} phase=${st.phase} beat=${st.beat} dlg=${(st.dialogueText || '').slice(0, 38)}`);
        if (st.chapterId === 'scene_2_armored_train') {
          transitionedToScene2 = true;
          console.log('[1B] Naturally transitioned to Scene 2!');
          break;
        }

        if (st.beat === 'knife_defiance_qte') {
          if (!qte1BPlayed) {
            await page.waitForTimeout(300);
            await snap(page, '15_scene1b_knife_qte.png', 'Scene 1B knife_defiance_qte');
            await auditHudOverlaps(page, 'scene1b_knife_qte');
          }
          const qteBtn = page.locator('[data-testid="qte-action-btn"]').first();
          if (await qteBtn.isVisible().catch(() => false)) {
            await qteBtn.click({ force: true });
          } else {
            await page.keyboard.press('Space');
          }
          await page.waitForTimeout(600);
          const afterStrike = await getState(page);
          if (afterStrike?.beat !== 'knife_defiance_qte') {
            qte1BPlayed = true;
            console.log('[1B] knife_defiance_qte struck!');
          }
          continue;
        }

        if (st.dialogueText && /chain|grab|rubble|girl|soldier|alive|collar|cattle/i.test(st.dialogueText) && !soldierSnapped) {
          await page.waitForTimeout(350);
          await snap(page, '14_scene1b_confrontation.png', `Scene 1B confrontation`);
          soldierSnapped = true;
        }

        if (st.dialogueText && /general|rifle|stop|train|recruit|enough|lower/i.test(st.dialogueText) && qte1BPlayed && !generalSnapped) {
          await page.waitForTimeout(350);
          await snap(page, '16_scene1b_general_intervention.png', `Scene 1B General intervention`);
          generalSnapped = true;
        }

        await advanceOneLine(page);
      }

      report.scene1BFindings = { qte1BPlayed, transitionedToScene2 };
    } catch (e) {
      console.error('[1B ERROR]', e.message);
      report.scene1BFindings.error = e.message;
    }

    // ── 4. SCENE 2 — THE ARMORED TRAIN ──────────────────────────────────────
    console.log('\n=== 4. SCENE 2 — FULL PLAYTHROUGH ===');
    let transitionedToScene3 = false;
    try {
      if (!transitionedToScene2) {
        await launchChapterViaUrlOrMenu(page, 'scene_2_armored_train', activeBaseUrl);
      } else {
        await page.waitForTimeout(900);
      }
      await snap(page, '17_scene2_train_opening.png', 'Scene 2 Armored Train opening');

      let skirtChecked = false;
      let generalTrainSnapped = false;

      for (let step = 0; step < 30; step++) {
        const st = await getState(page);
        if (!st) break;
        console.log(`[2 step ${step}] ch=${st.chapterId} phase=${st.phase} beat=${st.beat} dlg=${(st.dialogueText || '').slice(0, 38)}`);
        if (st.chapterId === 'scene_3_garrison_yard') {
          transitionedToScene3 = true;
          console.log('[2] Naturally transitioned to Scene 3!');
          break;
        }

        if (st.beat === 'check_skirt_empty') {
          await page.waitForTimeout(350);
          await snap(page, '19_scene2_check_skirt.png', 'Scene 2 check_skirt_empty');
          await auditHudOverlaps(page, 'scene2_check_skirt');
          const qteBtn = page.locator('[data-testid="qte-action-btn"]').first();
          if (await qteBtn.isVisible().catch(() => false)) {
            await qteBtn.click({ force: true });
          } else {
            await page.keyboard.press('KeyE');
          }
          await page.waitForFunction(
            () => document.querySelector('[data-testid="interactive-beat-overlay"]')?.getAttribute('data-beat') !== 'check_skirt_empty',
            undefined,
            { timeout: 15000 },
          ).catch(() => {});
          await page.waitForTimeout(400);
          skirtChecked = true;
          console.log('[2] check_skirt_empty completed!');
          continue;
        }

        if (step === 4 && !generalTrainSnapped) {
          await page.waitForTimeout(350);
          await snap(page, '18_scene2_actors_and_general.png', 'Scene 2 mid-dialogue General pose');
          generalTrainSnapped = true;
        }

        await advanceOneLine(page);
      }

      report.scene2Findings = { skirtChecked, transitionedToScene3 };
    } catch (e) {
      console.error('[2 ERROR]', e.message);
      report.scene2Findings.error = e.message;
    }

    // ── 5. SCENE 3 — SOUTHERN GARRISON & BREACH ─────────────────────────────
    console.log('\n=== 5. SCENE 3 — SKIP BUG + REAL GAMEPLAY ===');
    try {
      if (!transitionedToScene3) {
        await launchChapterViaUrlOrMenu(page, 'scene_3_garrison_yard', activeBaseUrl);
      } else {
        await page.waitForTimeout(900);
      }
      await snap(page, '20_scene3_intro_dialogue.png', 'Scene 3 intro dialogue');

      // 5A: Test SKIP SCENE on Scene 3 intro
      const skipBtn = page.locator('[data-testid="skip-scene-btn"]');
      if (await skipBtn.isVisible().catch(() => false)) {
        await skipBtn.click({ force: true });
        await page.waitForTimeout(900);
        const afterSkip = await getState(page);
        report.scene3SkipBug = {
          clickedSkip: true,
          resultingPhase: afterSkip?.phase,
          chapterId: afterSkip?.chapterId,
        };
        console.log('[3] After clicking SKIP SCENE:', JSON.stringify(report.scene3SkipBug));
        await snap(page, '21_scene3_skip_result.png', `Scene 3 SKIP SCENE -> phase=${afterSkip?.phase}`);

        if (afterSkip?.phase === 'victory') {
          const replayBtn = page.locator('button', { hasText: /replay/i }).first();
          if (await replayBtn.isVisible().catch(() => false)) {
            await replayBtn.click({ force: true });
            await page.waitForTimeout(1200);
          }
        }
      }

      // 5B: Advance Scene 3 intro dialogue normally until phase === 'playing'
      let introLines3 = 0;
      for (let step = 0; step < 25; step++) {
        const st = await getState(page);
        if (st?.phase === 'playing' && !st.dialogueText) break;
        await advanceOneLine(page);
        introLines3++;
      }
      await page.waitForTimeout(600);
      const s3Start = await getState(page);
      await snap(page, '22_scene3_phase31_arrival.png', `Scene 3 Phase 3.1 live (hasGasRig=${s3Start?.hasGasRig})`);
      await auditHudOverlaps(page, 'scene3_live_start');

      // Walk forward to claim Gas Rig
      const pos0 = s3Start?.playerPos;
      await page.keyboard.down('KeyW');
      await page.keyboard.down('ShiftLeft');
      await page.waitForTimeout(2400);
      await page.keyboard.up('ShiftLeft');
      await page.keyboard.up('KeyW');
      await page.keyboard.press('KeyE');
      await page.waitForTimeout(600);

      const s3AfterWalk = await getState(page);
      const pos1 = s3AfterWalk?.playerPos;
      const walkDisp = pos0 && pos1 ? Math.hypot(pos1.x - pos0.x, pos1.y - pos0.y, pos1.z - pos0.z) : 0;
      await snap(page, '23_scene3_after_walk_equip.png', `Scene 3 after walk/equip (disp=${walkDisp.toFixed(2)}m, rig=${s3AfterWalk?.hasGasRig})`);

      // Test Q/E grapples + Shift boost + Space jump
      await page.keyboard.down('KeyW');
      await page.keyboard.down('KeyQ');
      await page.keyboard.down('KeyE');
      await page.keyboard.down('ShiftLeft');
      await page.keyboard.press('Space');
      await page.waitForTimeout(1800);
      const s3Flight = await getState(page);
      await snap(page, '24_scene3_grapple_flight.png', `Scene 3 grapple flight (y=${s3Flight?.playerPos?.y?.toFixed(1)}, spd=${s3Flight?.speedMs?.toFixed(1)})`);
      await page.keyboard.up('ShiftLeft');
      await page.keyboard.up('KeyE');
      await page.keyboard.up('KeyQ');
      await page.keyboard.up('KeyW');

      // Pause modal in Scene 3
      await page.keyboard.press('KeyP');
      await page.waitForTimeout(500);
      await snap(page, '12_modal_pause.png', 'Pause modal (post ui-overhaul)');

      const flightDisp = pos1 && s3Flight?.playerPos
        ? Math.hypot(s3Flight.playerPos.x - pos1.x, s3Flight.playerPos.y - pos1.y, s3Flight.playerPos.z - pos1.z)
        : 0;

      report.scene3GameplayTelemetry = {
        introLinesAdvanced: introLines3,
        startPos: pos0,
        afterWalkPos: pos1,
        walkDisplacementM: Number(walkDisp.toFixed(2)),
        hasGasRigAfterWalk: s3AfterWalk?.hasGasRig,
        flightPos: s3Flight?.playerPos,
        flightSpeedMs: s3Flight?.speedMs,
        flightDisplacementM: Number(flightDisp.toFixed(2)),
        objective: s3Flight?.objective,
      };
      console.log('[3] Gameplay telemetry:', JSON.stringify(report.scene3GameplayTelemetry));
    } catch (e) {
      console.error('[3 ERROR]', e.message);
      report.scene3GameplayTelemetry.error = e.message;
    }

    // ── 6. MOBILE (390x844) AUDIT ───────────────────────────────────────────
    console.log('\n=== 6. MOBILE (390x844) AUDIT ===');
    try {
      const mobCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const mobPage = await mobCtx.newPage();
      await mobPage.goto(activeBaseUrl, { waitUntil: 'domcontentloaded' });
      await waitForGameReady(mobPage);
      await mobPage.waitForTimeout(800);
      await snap(mobPage, '25_mobile_title.png', 'Mobile 390x844 Title Screen');
      await auditHudOverlaps(mobPage, 'mobile_title');

      await mobPage.locator('[data-testid="open-chapters-btn"]').click({ force: true });
      await mobPage.waitForSelector('[data-testid="chapter-select-modal"]', { timeout: 10000 });
      await mobPage.waitForTimeout(450);
      await snap(mobPage, '26_mobile_chapter_select.png', 'Mobile 390x844 Chapter Select');

      await mobPage
        .locator('[data-testid="chapter-card-scene_3_garrison_yard"] button', { hasText: /launch/i })
        .first()
        .click({ force: true });
      await mobPage.waitForFunction(
        () =>
          window.__THREE_GAME_DIAGNOSTICS__?.state?.chapterId === 'scene_3_garrison_yard' &&
          window.__THREE_GAME_DIAGNOSTICS__?.state?.phase !== 'loading' &&
          window.__THREE_GAME_DIAGNOSTICS__?.state?.phase !== 'title',
        undefined,
        { timeout: 60000 },
      );
      await mobPage.waitForTimeout(800);
      await snap(mobPage, '27_mobile_scene3_dialogue.png', 'Mobile 390x844 Scene 3 Dialogue');

      for (let i = 0; i < 20; i++) {
        const st = await getState(mobPage);
        if (st?.phase === 'playing' && !st.dialogueText) break;
        await advanceOneLine(mobPage);
      }
      await mobPage.waitForTimeout(600);
      await snap(mobPage, '28_mobile_scene3_hud.png', 'Mobile 390x844 Scene 3 Live HUD + TouchControls');
      await auditHudOverlaps(mobPage, 'mobile_scene3_hud');
      await mobCtx.close();
    } catch (e) {
      console.error('[MOBILE ERROR]', e.message);
      report.mobileAudits.error = e.message;
    }

    await context.close();
    report.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(OUT_DIR, 'roast-telemetry.json'), JSON.stringify(report, null, 2));
    console.log('\nRoast playtest complete! Telemetry saved to artifacts/roast/roast-telemetry.json');
    console.log(`Errors: console=${report.consoleErrors.length}, page=${report.pageErrors.length}, net=${report.failedRequests.length}`);
  } finally {
    if (browser) await browser.close();
    if (server) server.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
