#!/usr/bin/env node
/**
 * Wintermall: Blackest Friday — Wave 2 Hard Playwright Live QA Audit & 2x2 Contact Sheet Capture
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w2";
fs.mkdirSync(TMP, { recursive: true });

// Start vite preview server
const server = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "4179", "--strictPort"], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"],
});

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Preview server did not start in time");
}

const consoleErrors = [];
const pageErrors = [];

try {
  await waitForServer("http://127.0.0.1:4179");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
    ],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4179", { waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), { timeout: 15000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitForModels());
  // Give flammenschwert.glb a brief moment to finish loading
  await page.waitForTimeout(700);

  // 1. Audit scene graph, Zero-Touch, Zero-Vibration, Brand-free UI
  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());

  // 2. Test UI Scaling (100 -> 125 -> 150 -> 100)
  const uiScaleOk = await page.evaluate(() => {
    window.__WINTERMALL_QA__.setUIScale(125);
    window.__WINTERMALL_QA__.setUIScale(150);
    window.__WINTERMALL_QA__.setUIScale(100);
    return true;
  });

  // 3. Test GM Menu Lock: guest blocked, sandro_walder allowed
  const gmLock = await page.evaluate(() => {
    window.__WINTERMALL_QA__.setPlayerId("guest");
    const guestOpen = window.__WINTERMALL_QA__.tryOpenGM();
    const guestCheat = window.__WINTERMALL_QA__.trySetGMCheat("godMode", true);

    window.__WINTERMALL_QA__.setPlayerId("sandro_walder");
    const ownerOpen = window.__WINTERMALL_QA__.tryOpenGM();
    const ownerCheat = window.__WINTERMALL_QA__.trySetGMCheat("godMode", true);
    window.__WINTERMALL_QA__.trySetGMCheat("godMode", false);
    return { guestOpen, guestCheat, ownerOpen, ownerCheat };
  });

  // 4. Test 2-File HMAC-SHA-256 Save + Tamper Rejection
  const saveAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testSignedSave());

  // 5. Capture 4 Live Gameplay QA Panels
  const s1 = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("atrium_tree"));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(TMP, "p1_atrium.png") });

  const s2 = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("combat_action"));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(TMP, "p2_combat.png") });

  const s3 = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("balcony_2f"));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(TMP, "p3_balcony.png") });

  const s4 = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("gm_menu"));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(TMP, "p4_gm.png") });

  await browser.close();

  const report = {
    modelsOk,
    consoleErrors,
    pageErrors,
    sceneAudit,
    zeroCheck,
    uiScaleOk,
    gmLock,
    saveAudit,
    telemetry: {
      atrium: { drawCalls: s1.drawCalls, triangles: s1.triangles, dpr: s1.dpr, activeZombies: s1.activeZombies },
      combat: { drawCalls: s2.drawCalls, triangles: s2.triangles, dpr: s2.dpr, activeZombies: s2.activeZombies, activeBosses: s2.activeBosses },
      balcony: { drawCalls: s3.drawCalls, triangles: s3.triangles, floor: s3.floor },
    },
  };
  console.log("QA_REPORT_JSON:" + JSON.stringify(report, null, 2));

  // Hard assertions
  if (consoleErrors.length > 0 || pageErrors.length > 0) throw new Error("Console/Page errors detected!");
  if (sceneAudit.transmissionCount !== 0) throw new Error("Forbidden transmission material detected!");
  if (zeroCheck.touchElementsCount !== 0 || zeroCheck.hasVibrationCalls || zeroCheck.brandNamesInUI.length > 0) throw new Error("Zero-Touch/Vibration/Brand-free check failed!");
  if (gmLock.guestOpen.allowed || gmLock.guestCheat.allowed || !gmLock.ownerOpen.allowed || !gmLock.ownerCheat.allowed) throw new Error("GM Lock check failed!");
  if (!saveAudit.autosaveOk || !saveAudit.manualOk || !saveAudit.tamperRejected) throw new Error("HMAC Save check failed!");
  if (s2.drawCalls > 350 || s2.triangles > 160000) throw new Error(`Budget exceeded: DC=${s2.drawCalls}, Tris=${s2.triangles}`);
} finally {
  server.kill("SIGTERM");
}
