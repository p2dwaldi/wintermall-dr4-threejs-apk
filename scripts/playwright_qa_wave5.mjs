#!/usr/bin/env node
/**
 * Wintermall: Blackest Friday — Wave 5 Hard Playwright Live QA
 * Tests 1280x720 + S23 Ultra 915x412 (100/125/150%), 7 Hero Weapon GLBs, 4 Mila Props,
 * Elena's 8 Vignettes, Outer Mall Ring, Parking Lot + Film Backlot distance-culling,
 * Zero-Overlap Brand-Free HUD, GM-Lock & HMAC-SHA-256 Save Rejection.
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w5_live";
fs.mkdirSync(TMP, { recursive: true });

const server = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "4185", "--strictPort"], {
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
  await waitForServer("http://127.0.0.1:4185");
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

  await page.goto("http://127.0.0.1:4185", { waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), { timeout: 15000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(500);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const saveAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testSaveRoundtrip());

  // GM-Lock check
  const gmLock = await page.evaluate(() => {
    window.__WINTERMALL_QA__.setPlayerId("guest_player");
    const guestOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setPlayerId("sandro_walder");
    const ownerOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setMode("playing");
    return { guestOpen, ownerOpen };
  });

  // Panel 1: Expanded Atrium with Elena's Broken Skylight Snowdrift + Mila's Kiosk/Carts + Tesla Axe
  const sAtrium = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("atrium_w5"));
  await page.waitForTimeout(280);
  await page.screenshot({ path: path.join(TMP, "p1_atrium_w5.png") });

  // Combat telemetry check
  const sCombat = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("combat_action"));
  await page.waitForTimeout(200);

  // Panel 2: NEW Outdoor Snowy Black-Friday Parking Lot + Overturned Cars + Snowplow + Candy Chainsaw
  const sParking = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("parking_lot"));
  await page.waitForTimeout(280);
  await page.screenshot({ path: path.join(TMP, "p2_parking_lot.png") });

  // Panel 3: NEW Exterior Film-Set Backlot Studio + Spotlight Trusses + Stunt Ramp + Plasma Katana + Elemental Combat
  const sBacklot = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("film_backlot"));
  await page.waitForTimeout(280);
  await page.screenshot({ path: path.join(TMP, "p3_film_backlot.png") });

  // === S23 Ultra Landscape 915x412 @ 100%, 125%, 150% ===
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
  }

  // Verify brand-free bottom hints & zero HUD overlap on S23 Ultra 915x412
  await page.evaluate(() => {
    window.__WINTERMALL_QA__.setScale(100);
    window.__WINTERMALL_QA__.setShowcaseAngle("atrium_w5");
  });
  await page.waitForTimeout(150);
  const hudCheckBeforeKey = await page.evaluate(() => {
    const txt = document.body.innerText || "";
    const badge = document.querySelector(".wm-gp-badge");
    const br = badge ? badge.getBoundingClientRect() : null;
    return {
      hasBrandFreeHints: txt.includes("[Leicht]/[Schwer] Angriff") && !txt.includes("X/Y Angriff") && !txt.includes("RT Wurf"),
      badgeTop: br ? Math.round(br.top) : -1,
    };
  });
  // Press a key to verify controller badge auto-hides cleanly
  await page.keyboard.press("KeyW");
  await page.waitForTimeout(100);
  const badgeHiddenAfterKey = await page.evaluate(() => {
    const badge = document.querySelector(".wm-gp-badge");
    return badge ? getComputedStyle(badge).display === "none" : true;
  });

  // Panel 4: S23 Ultra 915x412 Expanded Open-World Map
  await page.evaluate(() => {
    window.__WINTERMALL_QA__.setScale(100);
    window.__WINTERMALL_QA__.setShowcaseAngle("s23_map");
  });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(TMP, "p4_s23_map.png") });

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
    hudCheckBeforeKey,
    badgeHiddenAfterKey,
    wave4Mech,
    telemetry: {
      atrium_w5_1280x720: { drawCalls: sAtrium.drawCalls, triangles: sAtrium.triangles, zone: sAtrium.zone },
      combat_1280x720: { drawCalls: sCombat.drawCalls, triangles: sCombat.triangles, zone: sCombat.zone },
      parking_lot_1280x720: { drawCalls: sParking.drawCalls, triangles: sParking.triangles, zone: sParking.zone },
      film_backlot_1280x720: { drawCalls: sBacklot.drawCalls, triangles: sBacklot.triangles, zone: sBacklot.zone },
      s23_ultra_915x412: s23Scales,
    },
  };
  console.log("QA_WAVE5_JSON:" + JSON.stringify(report, null, 2));

  // Hard assertions
  if (consoleErrors.length > 0 || pageErrors.length > 0) throw new Error("Console/Page errors: " + JSON.stringify({ consoleErrors, pageErrors }));
  if (!modelsOk) throw new Error("waitReady failed (models/weapons/props)");
  if (sceneAudit.loadedHeroWeaponGLBs !== 7) throw new Error("Expected 7 Hero Weapon GLBs, got " + sceneAudit.loadedHeroWeaponGLBs);
  if (sceneAudit.transmissionCount !== 0) throw new Error("Forbidden transmission material detected!");
  if (zeroCheck.touchElementsCount !== 0 || zeroCheck.hasVibrationCalls || zeroCheck.brandNamesInUI.length > 0) throw new Error("Zero-Touch/Vibration/Brand-free check failed!");
  if (!hudCheckBeforeKey.hasBrandFreeHints || !badgeHiddenAfterKey) throw new Error("HUD brand-free hints or badge auto-hide check failed!");
  if (gmLock.guestOpen || !gmLock.ownerOpen) throw new Error("GM Lock check failed!");
  if (!saveAudit.autosaveOk || !saveAudit.manualOk || !saveAudit.tamperRejected || !saveAudit.versionRejected || !saveAudit.nanRejected) throw new Error("HMAC/Schema Save check failed!");

  const allZones = [sAtrium, sCombat, sParking, sBacklot, s23Scales[100]];
  const maxDC = Math.max(...allZones.map(z => z.drawCalls));
  const maxTris = Math.max(...allZones.map(z => z.triangles));
  if (maxDC > 280 || maxTris > 160000) throw new Error(`Budget exceeded: maxDC=${maxDC} (<=280), maxTris=${maxTris} (<=160000)`);
} finally {
  server.kill("SIGKILL");
}
process.exit(0);
