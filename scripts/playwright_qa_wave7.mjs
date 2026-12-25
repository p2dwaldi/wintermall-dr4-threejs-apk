#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w6_live";
fs.mkdirSync(TMP, { recursive: true });

const server = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "4186", "--strictPort"], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"],
});

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const r = await fetch(url); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Preview server did not start in time");
}

const consoleErrors = [];
const pageErrors = [];

try {
  await waitForServer("http://127.0.0.1:4186");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4186", { waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), { timeout: 15000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(500);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const saveAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testSaveRoundtrip());

  const gmLock = await page.evaluate(() => {
    window.__WINTERMALL_QA__.setPlayerId("guest_player");
    const guestOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setPlayerId("sandro_walder");
    const ownerOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setMode("playing");
    return { guestOpen, ownerOpen };
  });

  const sAtrium = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("atrium_w6"));
  await page.waitForTimeout(280);
  await page.screenshot({ path: path.join(TMP, "p1_atrium_w6.png") });

  const sFoodCourt = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("food_court_gino"));
  await page.waitForTimeout(280);
  await page.screenshot({ path: path.join(TMP, "p2_food_court_gino.png") });

  const sCombat = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("combat_action"));
  await page.waitForTimeout(200);

  const sParking = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("parking_lot"));
  await page.waitForTimeout(280);
  await page.screenshot({ path: path.join(TMP, "p3_parking_lot_w6.png") });

  const sBacklot = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("film_backlot"));
  await page.waitForTimeout(200);

  await page.evaluate(() => window.__WINTERMALL_QA__.setMode("map"));
  await page.waitForTimeout(180);
  const mapModalCheck = await page.evaluate(() => {
    const txt = document.body.innerText || "";
    const hasBrandFreeMap = txt.includes("[Steuerkreuz ←/→] Etage wechseln") && txt.includes("[Zurück / Karte] Schliessen");
    const hasLegacyLetters = txt.includes("D-Pad ←/→ oder Y") || txt.includes("B / Karte:");
    return { hasBrandFreeMap, hasLegacyLetters };
  });

  await page.setViewportSize({ width: 915, height: 412 });
  const s23Scales = {};
  for (const sc of [100, 125, 150]) {
    await page.evaluate((s) => {
      window.__WINTERMALL_QA__.setScale(s);
      window.__WINTERMALL_QA__.setShowcaseAngle("balcony_2f");
    }, sc);
    await page.waitForTimeout(180);
    const st = await page.evaluate(() => window.__WINTERMALL_QA__.getStats());
    const hudMetrics = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll(".wm-hud .wm-card")).filter((el) => {
        const cs = getComputedStyle(el);
        return cs.display !== "none" && cs.visibility !== "hidden" && el.getBoundingClientRect().width > 0;
      });
      const rects = cards.map((el) => el.getBoundingClientRect());
      let overlaps = 0;
      let clipped = 0;
      for (let i = 0; i < rects.length; i++) {
        const a = rects[i];
        if (a.top < -1 || a.left < -1 || a.bottom > window.innerHeight + 1 || a.right > window.innerWidth + 1) clipped++;
        for (let j = i + 1; j < rects.length; j++) {
          const b = rects[j];
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 4 && oy > 4) overlaps++;
        }
      }
      return { overlaps, clipped };
    });
    s23Scales[sc] = { drawCalls: st.drawCalls, triangles: st.triangles, floor: st.floor, width: st.width, height: st.height, hudOverlaps: hudMetrics.overlaps, hudClipped: hudMetrics.clipped };
  }

  await page.evaluate(() => {
    window.__WINTERMALL_QA__.setScale(100);
    window.__WINTERMALL_QA__.setShowcaseAngle("balcony_2f");
  });
  await page.waitForTimeout(250);
  const hudCheckBeforeKey = await page.evaluate(() => {
    const txt = document.body.innerText || "";
    return { hasBrandFreeHints: txt.includes("[Leicht]/[Schwer] Angriff") && !txt.includes("X/Y Angriff") && !txt.includes("RT Wurf") };
  });
  await page.keyboard.press("KeyW");
  await page.waitForTimeout(120);
  const badgeHiddenAfterKey = await page.evaluate(() => {
    const badge = document.querySelector(".wm-gp-badge");
    return badge ? getComputedStyle(badge).display === "none" : true;
  });
  await page.screenshot({ path: path.join(TMP, "p4_s23_og1_balcony.png") });

  const wave4Mech = await page.evaluate(() => window.__WINTERMALL_QA__.testWave4Mechanics());
  await browser.close();

  const compPy = [
    "from PIL import Image, ImageDraw",
    "W, H, HDR = 960, 540, 28",
    "sheet = Image.new(\"RGB\", (W * 2, (H + HDR) * 2), (12, 16, 24))",
    "panels = [",
    "  (\"" + path.join(TMP, "p1_atrium_w6.png") + "\", (0, 0), \"1. Mall Atrium Perfection (Tree, Escalators, Mila Kiosk, CC0 Props & Flammenschwert)\"),",
    "  (\"" + path.join(TMP, "p2_food_court_gino.png") + "\", (W, 0), \"2. Dressed Food Court (Menu Boards, Wainscoting, Warm Wood Tables & Chef Gino)\"),",
    "  (\"" + path.join(TMP, "p3_parking_lot_w6.png") + "\", (0, H + HDR), \"3. Snowy Parking Lot (Sculpted Snowplow GLB, 5-Color Sedans, Soft Snowdrifts)\"),",
    "  (\"" + path.join(TMP, "p4_s23_og1_balcony.png") + "\", (W, H + HDR), \"4. S23 Ultra 915x412 OG1 Balcony (Zero-Clip Zero-Overlap Brand-Free HUD)\"),",
    "]",
    "draw = ImageDraw.Draw(sheet)",
    "for pth, (ox, oy), lbl in panels:",
    "  draw.rectangle([ox, oy, ox + W, oy + HDR], fill=(12, 16, 24))",
    "  draw.text((ox + 10, oy + 7), lbl, fill=(255, 214, 128))",
    "  im = Image.open(pth).convert(\"RGB\").resize((W, H), Image.LANCZOS)",
    "  sheet.paste(im, (ox, oy + HDR))",
    "sheet.save(\"/workspace/wintermall-dr4/qa_wave7_contact_sheet.jpg\", \"JPEG\", quality=88)",
  ].join("\n");
  fs.writeFileSync(path.join(TMP, "comp.py"), compPy);
  execSync("python3 " + path.join(TMP, "comp.py"));

  const report = {
    modelsOk, consoleErrors, pageErrors, sceneAudit, zeroCheck, gmLock, saveAudit,
    mapModalCheck, hudCheckBeforeKey, badgeHiddenAfterKey, wave4Mech,
    telemetry: {
      atrium_w6_1280x720: { drawCalls: sAtrium.drawCalls, triangles: sAtrium.triangles, zone: sAtrium.zone },
      food_court_gino_1280x720: { drawCalls: sFoodCourt.drawCalls, triangles: sFoodCourt.triangles, zone: sFoodCourt.zone },
      combat_1280x720: { drawCalls: sCombat.drawCalls, triangles: sCombat.triangles, zone: sCombat.zone },
      parking_lot_1280x720: { drawCalls: sParking.drawCalls, triangles: sParking.triangles, zone: sParking.zone },
      film_backlot_1280x720: { drawCalls: sBacklot.drawCalls, triangles: sBacklot.triangles, zone: sBacklot.zone },
      s23_ultra_915x412: s23Scales,
    },
  };
  console.log("QA_WAVE7_JSON:" + JSON.stringify(report, null, 2));

  if (consoleErrors.length > 0 || pageErrors.length > 0) throw new Error("Console/Page errors: " + JSON.stringify({ consoleErrors, pageErrors }));
  if (!modelsOk) throw new Error("waitReady failed (models/weapons/props/cc0)");
  if (sceneAudit.loadedHeroWeaponGLBs !== 7) throw new Error("Expected 7 Hero Weapon GLBs, got " + sceneAudit.loadedHeroWeaponGLBs);
  if (sceneAudit.transmissionCount !== 0) throw new Error("Forbidden transmission material detected!");
  if (zeroCheck.touchElementsCount !== 0 || zeroCheck.hasVibrationCalls || zeroCheck.brandNamesInUI.length > 0) throw new Error("Zero-Touch/Vibration/Brand-free check failed!");
  if (!mapModalCheck.hasBrandFreeMap || mapModalCheck.hasLegacyLetters) throw new Error("Map modal brand-free check failed!");
  if (!hudCheckBeforeKey.hasBrandFreeHints || !badgeHiddenAfterKey) throw new Error("HUD brand-free hints or badge auto-hide check failed!");
  if (gmLock.guestOpen || !gmLock.ownerOpen) throw new Error("GM Lock check failed!");
  if (!saveAudit.autosaveOk || !saveAudit.manualOk || !saveAudit.tamperRejected || !saveAudit.versionRejected || !saveAudit.nanRejected) throw new Error("HMAC/Schema Save check failed!");
  for (const sc of [100, 125, 150]) {
    if (s23Scales[sc].hudOverlaps > 0) throw new Error("HUD overlap detected on S23 Ultra @ " + sc + "%");
    if (s23Scales[sc].hudClipped > 0) throw new Error("HUD clipping detected on S23 Ultra @ " + sc + "%");
  }
  const allZones = [sAtrium, sFoodCourt, sCombat, sParking, sBacklot, s23Scales[100]];
  const maxDC = Math.max(...allZones.map(z => z.drawCalls));
  const maxTris = Math.max(...allZones.map(z => z.triangles));
  if (maxDC > 280 || maxTris > 160000) throw new Error("Budget exceeded: maxDC=" + maxDC + " (<=280), maxTris=" + maxTris + " (<=160000)");
} finally {
  server.kill("SIGKILL");
}
process.exit(0);