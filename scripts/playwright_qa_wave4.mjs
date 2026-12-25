#!/usr/bin/env node
/**
 * Wintermall: Blackest Friday — Wave 4 Hard Playwright Live QA (1280x720 + S23 Ultra 915x412 100/125/150%)
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w4_live";
fs.mkdirSync(TMP, { recursive: true });

const server = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "4181", "--strictPort"], {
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
  await waitForServer("http://127.0.0.1:4181");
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

  // === PASS A: Desktop 1280x720 ===
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4181", { waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), { timeout: 15000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(600);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const saveAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testSaveRoundtrip());

  // GM-Lock check: guest blocked, sandro_walder allowed
  const gmLock = await page.evaluate(() => {
    window.__WINTERMALL_QA__.setPlayerId("guest_player");
    const guestOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setPlayerId("sandro_walder");
    const ownerOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setMode("playing");
    return { guestOpen, ownerOpen };
  });

  // Capture Panel 1: Midnight-Skylight vs Warm Christmas Mall + Snowflakes + Flammenschwert
  const s1 = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("atrium_tree"));
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(TMP, "p1_atrium.png") });

  // Capture Panel 2: Intense Elemental Combat (Fire Wave / Chain Lightning / Gore + Black Knight + Combo Tier)
  const s2 = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("combat_action"));
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(TMP, "p2_combat.png") });

  // Capture Panel 4: Radial Slow-Mo Weapon Wheel
  const s4 = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("wheel"));
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(TMP, "p4_wheel.png") });

  // === PASS B: S23 Ultra Landscape 915x412 at 100%, 125%, 150% UI scale ===
  await page.setViewportSize({ width: 915, height: 412 });
  const s23Scales = {};
  for (const sc of [100, 125, 150]) {
    await page.evaluate((s) => {
      window.__WINTERMALL_QA__.setScale(s);
      window.__WINTERMALL_QA__.setShowcaseAngle("balcony_2f");
    }, sc);
    await page.waitForTimeout(180);
    const st = await page.evaluate(() => window.__WINTERMALL_QA__.getStats());
    s23Scales[sc] = { drawCalls: st.drawCalls, triangles: st.triangles, floor: st.floor, width: st.width, height: st.height };
    if (sc === 100) {
      await page.screenshot({ path: path.join(TMP, "p3_s23_balcony.png") });
    }
  }

  // Also check Pause Menu Export/Import JSON visibility at S23 Ultra 915x412
  const pauseCheck = await page.evaluate(() => {
    window.__WINTERMALL_QA__.setScale(100);
    window.__WINTERMALL_QA__.setMode("pause");
    const txt = document.body.innerText || "";
    return {
      hasExportAutosave: txt.includes("Autosave als JSON exportieren"),
      hasExportManual: txt.includes("Manuellen Spielstand als JSON exportieren"),
      hasImportJson: txt.includes("Signierten Spielstand (JSON) importieren"),
    };
  });

  const wave4Mech = await page.evaluate(() => window.__WINTERMALL_QA__.testWave4Mechanics());

  await browser.close();

  const report = {
    modelsOk,
    consoleErrors,
    pageErrors,
    sceneAudit,
    zeroCheck,
    gmLock,
    saveAudit,
    wave4Mech,
    pauseCheck,
    telemetry: {
      atrium_1280x720: { drawCalls: s1.drawCalls, triangles: s1.triangles, dpr: s1.dpr, activeZombies: s1.activeZombies },
      combat_1280x720: { drawCalls: s2.drawCalls, triangles: s2.triangles, dpr: s2.dpr, activeZombies: s2.activeZombies, activeBosses: s2.activeBosses },
      wheel_1280x720: { drawCalls: s4.drawCalls, triangles: s4.triangles },
      s23_ultra_915x412: s23Scales,
    },
  };
  console.log("QA_WAVE4_JSON:" + JSON.stringify(report, null, 2));

  // Hard assertions
  if (consoleErrors.length > 0 || pageErrors.length > 0) throw new Error("Console/Page errors: " + JSON.stringify({ consoleErrors, pageErrors }));
  if (!modelsOk) throw new Error("Some GLB models failed to load!");
  if (sceneAudit.transmissionCount !== 0) throw new Error("Forbidden transmission material detected!");
  if (zeroCheck.touchElementsCount !== 0 || zeroCheck.hasVibrationCalls || zeroCheck.brandNamesInUI.length > 0) throw new Error("Zero-Touch/Vibration/Brand-free check failed!");
  if (gmLock.guestOpen || !gmLock.ownerOpen) throw new Error("GM Lock check failed!");
  if (!saveAudit.autosaveOk || !saveAudit.manualOk || !saveAudit.tamperRejected || !saveAudit.versionRejected || !saveAudit.nanRejected) throw new Error("HMAC/Schema Save check failed!");
  if (!wave4Mech.gmRejectedForGuest || !wave4Mech.dotKillCounted || !wave4Mech.deadZombieRecycled || !wave4Mech.chainLightningWorked || !wave4Mech.hasBlackKnightModel) throw new Error("Wave 4 mechanics check failed!");
  if (!pauseCheck.hasExportAutosave || !pauseCheck.hasExportManual || !pauseCheck.hasImportJson) throw new Error("Pause JSON Export/Import UI missing!");

  const maxDC = Math.max(s1.drawCalls, s2.drawCalls, s23Scales[100].drawCalls);
  const maxTris = Math.max(s1.triangles, s2.triangles, s23Scales[100].triangles);
  if (maxDC > 280 || maxTris > 160000) throw new Error(`Budget exceeded: maxDC=${maxDC} (<=280), maxTris=${maxTris} (<=160000)`);
} finally {
  server.kill("SIGKILL");
}
process.exit(0);
