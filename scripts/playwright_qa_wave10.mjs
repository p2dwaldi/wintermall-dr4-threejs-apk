#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w10_live";
fs.mkdirSync(TMP, { recursive: true });

const server = spawn("./node_modules/.bin/vite", ["preview", "--host", "127.0.0.1", "--port", "4192", "--strictPort"], {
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
  await waitForServer("http://127.0.0.1:4192");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4192", { waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), { timeout: 15000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(400);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const saveAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testSaveRoundtrip());
  const lootAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testLootCrateSmash());

  const gmLock = await page.evaluate(() => {
    window.__WINTERMALL_QA__.setPlayerId("guest_player");
    const guestOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setPlayerId("sandro_walder");
    const ownerOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setMode("playing");
    return { guestOpen, ownerOpen };
  });

  const sStart = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("start"));
  await page.waitForTimeout(200);
  const sAtrium = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("atrium_w6"));
  await page.waitForTimeout(200);
  const sFoodCourt = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("food_court_gino"));
  await page.waitForTimeout(200);
  const sParking = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("parking_lot"));
  await page.waitForTimeout(200);

  // PANEL 1: Shopping Gallery Stampede with Rabatt-Rainer, Discount Terminal, PA Ticker & thermite_scythe
  const sStampede = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("stampede_rainer_w10"));
  await page.waitForTimeout(320);
  await page.screenshot({ path: path.join(TMP, "p1_stampede_rainer.png") });

  // PANEL 2: Atrium Toy-Emporium-Hinterhalt with Spielzeug-Tueftler Tobi, Golden Gift Crate, Health Food & blizzard_staff
  const sTobi = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("atrium_tobi_w10"));
  await page.waitForTimeout(320);
  await page.screenshot({ path: path.join(TMP, "p2_atrium_tobi.png") });

  // PANEL 3: Breakable Loot Crate Smash + +30 HP / +120 PP Popup + Active Combat & Gore (holiday_wreath_saw)
  const sCrate = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("crate_smash_w10"));
  await page.waitForTimeout(320);
  await page.screenshot({ path: path.join(TMP, "p3_crate_smash.png") });

  // PANEL 4: S23 Ultra 915x412 @ 100 / 125 / 150% Live Action + OG1 Balcony budget check
  const s23Page = page;
  await s23Page.setViewportSize({ width: 915, height: 412 });
  await s23Page.waitForTimeout(200);

  const sBalconyS23 = await s23Page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("balcony_2f"));
  await s23Page.waitForTimeout(200);
  const sS23Action = await s23Page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("s23_action_w10"));
  await s23Page.waitForTimeout(280);

  const hudAuditByScale = {};
  for (const sc of [100, 125, 150]) {
    await s23Page.evaluate((scale) => window.__WINTERMALL_QA__.setScale(scale), sc);
    await s23Page.waitForTimeout(140);
    if (sc === 100) {
      await s23Page.screenshot({ path: path.join(TMP, "p4_s23_action.png") });
    }
    hudAuditByScale[sc] = await s23Page.evaluate(() => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const cards = Array.from(document.querySelectorAll(".wm-hud .wm-card")).filter((el) => {
        const st = getComputedStyle(el);
        return st.display !== "none" && st.visibility !== "hidden" && el.getBoundingClientRect().width > 2;
      });
      const rects = cards.map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      });
      let overlaps = 0;
      let clipped = 0;
      for (let i = 0; i < rects.length; i++) {
        const a = rects[i];
        if (a.left < -1 || a.top < -1 || a.right > vw + 1 || a.bottom > vh + 1) clipped++;
        for (let j = i + 1; j < rects.length; j++) {
          const b = rects[j];
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 2 && oy > 2) overlaps++;
        }
      }
      return { cards: rects.length, overlaps, clipped };
    });
  }

  execSync(`python3 -c '
from PIL import Image, ImageDraw
import os
TMP = "${TMP}"
OUT = "${ROOT}/qa_wave10_contact_sheet.jpg"
W, H = 1920, 1080
sheet = Image.new("RGB", (W, H), (12, 16, 24))
draw = ImageDraw.Draw(sheet)
panels = [
  ("p1_stampede_rainer.png", "1. Shopping Gallery Stampede — Boss Rabatt-Rainer, Discount Terminal, PA Ticker & Thermite Scythe", 0, 0),
  ("p2_atrium_tobi.png",     "2. Atrium Toy-Emporium-Hinterhalt — Boss Tueftler Tobi, Golden Gift Crate, +30HP Food & Blizzard Staff", 960, 0),
  ("p3_crate_smash.png",     "3. Breakable Loot Crate Smash + +30 HP / +120 PP Popups & Wreath Saw Combat", 0, 540),
  ("p4_s23_action.png",      "4. S23 Ultra 915x412 Live Action — Cryo Hammer, Zero-Clip / Zero-Overlap Unified Brand-Free HUD", 960, 540),
]
for fn, title, x0, y0 in panels:
  im = Image.open(os.path.join(TMP, fn)).convert("RGB").resize((952, 504), Image.LANCZOS)
  sheet.paste(im, (x0 + 4, y0 + 30))
  draw.rectangle([x0 + 4, y0 + 2, x0 + 956, y0 + 28], fill=(24, 30, 44))
  draw.text((x0 + 12, y0 + 8), title, fill=(255, 214, 130))
sheet.save(OUT, "JPEG", quality=88)
print("Saved", OUT, os.path.getsize(OUT)//1024, "KB")
'`, { stdio: "inherit" });

  const zones = {
    startOrbit: { dc: sStart.drawCalls, tris: sStart.triangles },
    atrium: { dc: sAtrium.drawCalls, tris: sAtrium.triangles },
    stampedeRainer: { dc: sStampede.drawCalls, tris: sStampede.triangles },
    atriumTobi: { dc: sTobi.drawCalls, tris: sTobi.triangles },
    foodCourtGino: { dc: sFoodCourt.drawCalls, tris: sFoodCourt.triangles },
    parkingLot: { dc: sParking.drawCalls, tris: sParking.triangles },
    s23Balcony: { dc: sBalconyS23.drawCalls, tris: sBalconyS23.triangles },
    s23Action: { dc: sS23Action.drawCalls, tris: sS23Action.triangles },
  };

  const report = {
    modelsOk,
    consoleErrors,
    pageErrors,
    sceneAudit,
    zeroCheck,
    saveAudit,
    lootAudit,
    gmLock,
    hudAuditByScale,
    zones,
  };
  console.log("WAVE10_QA_JSON=" + JSON.stringify(report, null, 2));

  const maxDc = Math.max(...Object.values(zones).map((z) => z.dc));
  const maxTris = Math.max(...Object.values(zones).map((z) => z.tris));
  const totalOverlaps = Object.values(hudAuditByScale).reduce((a, b) => a + b.overlaps, 0);
  const totalClipped = Object.values(hudAuditByScale).reduce((a, b) => a + b.clipped, 0);

  await browser.close();

  const ok =
    modelsOk &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    sceneAudit.loadedHeroWeaponGLBs === 13 &&
    sceneAudit.transmissionCount === 0 &&
    zeroCheck.touchElementsCount === 0 &&
    !zeroCheck.hasVibrationCalls &&
    zeroCheck.brandNamesInUI.length === 0 &&
    !gmLock.guestOpen && gmLock.ownerOpen &&
    saveAudit.autosaveOk && saveAudit.manualOk && saveAudit.tamperRejected && saveAudit.versionRejected && saveAudit.nanRejected &&
    lootAudit.crateSmashed && lootAudit.pickupDropped && lootAudit.collectedOk &&
    totalOverlaps === 0 && totalClipped === 0 &&
    maxDc <= 280 && maxTris <= 160000;

  if (!ok) {
    console.error("WAVE 10 HARD QA GATE FAILED!", { maxDc, maxTris, totalOverlaps, totalClipped });
    process.exit(1);
  }
  console.log("WAVE 10 HARD QA GATE: 100% PASS!", { maxDc, maxTris, totalOverlaps, totalClipped });
} finally {
  server.kill("SIGTERM");
}
