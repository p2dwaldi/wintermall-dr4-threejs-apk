#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w8_live";
fs.mkdirSync(TMP, { recursive: true });

const server = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "4188", "--strictPort"], {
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
  await waitForServer("http://127.0.0.1:4188");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4188", { waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), { timeout: 15000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(500);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const saveAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testSaveRoundtrip());
  const hasRealFileInput = await page.evaluate(() => Boolean(document.querySelector('input[type="file"][accept*=".json"]')));

  const gmLock = await page.evaluate(() => {
    window.__WINTERMALL_QA__.setPlayerId("guest_player");
    const guestOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setPlayerId("sandro_walder");
    const ownerOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setMode("playing");
    return { guestOpen, ownerOpen };
  });

  // Panel 1: Cinematic Festive Start Screen Orbit (1280x720)
  const sStart = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("start"));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(TMP, "p1_start_orbit.png") });

  // Panel 2: Richly Furnished Shopping & Arcade Gallery (NEW CC0 Arcade, Clothing Racks, Vending, Baskets, Benches + Flammenschwert)
  const sShopping = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("shopping_arcade_w8"));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(TMP, "p2_shopping_arcade.png") });

  // Panel 3: Interactive DR4 Kombi-Werkbank Overlay inside Security Shelter
  const sWorkbench = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("workbench_overlay"));
  await page.waitForTimeout(260);
  await page.screenshot({ path: path.join(TMP, "p3_workbench_overlay.png") });

  // Functional Workbench QA check (proximity prompt -> open -> repair 150 PP -> close)
  const workbenchAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testWorkbench());

  // Other zones budget telemetry (Atrium, Food Court, Snowy Parking Lot)
  const sAtrium = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("atrium_w6"));
  await page.waitForTimeout(180);
  const sFoodCourt = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("food_court_gino"));
  await page.waitForTimeout(180);
  const sParking = await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("parking_lot"));
  await page.waitForTimeout(180);

  // S23 Ultra 915x412 @ 100 / 125 / 150% (OG1 Balcony + Live Action)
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

  // Panel 4: S23 Ultra 915x412 Live Action with Atrium Lanterns, Benches, Fire Extinguishers & Zero-Clip HUD
  await page.evaluate(() => {
    window.__WINTERMALL_QA__.setScale(100);
    window.__WINTERMALL_QA__.setShowcaseAngle("s23_action_w8");
  });
  await page.waitForTimeout(260);
  await page.keyboard.press("KeyW");
  await page.waitForTimeout(120);
  const sS23Action = await page.evaluate(() => window.__WINTERMALL_QA__.getStats());
  await page.screenshot({ path: path.join(TMP, "p4_s23_action.png") });

  const wave4Mech = await page.evaluate(() => window.__WINTERMALL_QA__.testWave4Mechanics());
  await browser.close();

  const compPy = [
    "from PIL import Image, ImageDraw",
    "W, H, HDR = 960, 540, 28",
    "sheet = Image.new(\"RGB\", (W * 2, (H + HDR) * 2), (12, 16, 24))",
    "panels = [",
    "  (\"" + path.join(TMP, "p1_start_orbit.png") + "\", (0, 0), \"1. Cinematic Festive Start Screen Orbit (Atrium Tree, Snowflakes, Lanterns & Zombies)\"),",
    "  (\"" + path.join(TMP, "p2_shopping_arcade.png") + "\", (W, 0), \"2. Shopping & Arcade Gallery (CC0 Pack #2: Arcades, Racks, Vending, Baskets, Benches)\"),",
    "  (\"" + path.join(TMP, "p3_workbench_overlay.png") + "\", (0, H + HDR), \"3. Interactive DR4 Kombi-Werkbank Overlay (Security Shelter, Brand-Free, S23-Safe)\"),",
    "  (\"" + path.join(TMP, "p4_s23_action.png") + "\", (W, H + HDR), \"4. S23 Ultra 915x412 Live Action (Atrium Lanterns, Benches, Extinguishers & Zero-Clip HUD)\"),",
    "]",
    "draw = ImageDraw.Draw(sheet)",
    "for pth, (ox, oy), lbl in panels:",
    "  draw.rectangle([ox, oy, ox + W, oy + HDR], fill=(12, 16, 24))",
    "  draw.text((ox + 10, oy + 7), lbl, fill=(255, 214, 128))",
    "  im = Image.open(pth).convert(\"RGB\").resize((W, H), Image.LANCZOS)",
    "  sheet.paste(im, (ox, oy + HDR))",
    "sheet.save(\"/workspace/wintermall-dr4/qa_wave8_contact_sheet.jpg\", \"JPEG\", quality=88)",
  ].join("\n");
  fs.writeFileSync(path.join(TMP, "comp.py"), compPy);
  execSync("python3 " + path.join(TMP, "comp.py"));

  const report = {
    modelsOk,
    hasRealFileInput,
    consoleErrors,
    pageErrors,
    sceneAudit,
    zeroCheck,
    gmLock,
    saveAudit,
    workbenchAudit,
    wave4Mech,
    telemetry: {
      start_orbit_1280x720: { drawCalls: sStart.drawCalls, triangles: sStart.triangles, zone: sStart.zone },
      atrium_1280x720: { drawCalls: sAtrium.drawCalls, triangles: sAtrium.triangles, zone: sAtrium.zone },
      shopping_arcade_1280x720: { drawCalls: sShopping.drawCalls, triangles: sShopping.triangles, zone: sShopping.zone },
      workbench_1280x720: { drawCalls: sWorkbench.drawCalls, triangles: sWorkbench.triangles, zone: sWorkbench.zone },
      food_court_1280x720: { drawCalls: sFoodCourt.drawCalls, triangles: sFoodCourt.triangles, zone: sFoodCourt.zone },
      parking_lot_1280x720: { drawCalls: sParking.drawCalls, triangles: sParking.triangles, zone: sParking.zone },
      s23_action_915x412: { drawCalls: sS23Action.drawCalls, triangles: sS23Action.triangles, zone: sS23Action.zone },
      s23_og1_balcony_915x412: s23Scales,
    },
  };
  console.log("QA_WAVE8_JSON:" + JSON.stringify(report, null, 2));

  if (consoleErrors.length > 0 || pageErrors.length > 0) throw new Error("Console/Page errors: " + JSON.stringify({ consoleErrors, pageErrors }));
  if (!modelsOk) throw new Error("waitReady failed (expected 25 world props + 7 hero weapons + Hank + zombies)");
  if (!hasRealFileInput) throw new Error("Missing real file-picker <input type='file' accept='.json'>");
  if (sceneAudit.loadedHeroWeaponGLBs !== 7) throw new Error("Expected 7 Hero Weapon GLBs, got " + sceneAudit.loadedHeroWeaponGLBs);
  if (sceneAudit.transmissionCount !== 0) throw new Error("Forbidden transmission material detected!");
  if (zeroCheck.touchElementsCount !== 0 || zeroCheck.hasVibrationCalls || zeroCheck.brandNamesInUI.length > 0) throw new Error("Zero-Touch/Vibration/Brand-free check failed!");
  if (gmLock.guestOpen || !gmLock.ownerOpen) throw new Error("GM Lock check failed!");
  if (!saveAudit.autosaveOk || !saveAudit.manualOk || !saveAudit.tamperRejected || !saveAudit.versionRejected || !saveAudit.nanRejected) throw new Error("HMAC/Schema Save check failed!");
  if (!workbenchAudit.promptVisible || !workbenchAudit.openedOk || !workbenchAudit.repairedOk || !workbenchAudit.closedOk) throw new Error("Workbench audit failed: " + JSON.stringify(workbenchAudit));
  for (const sc of [100, 125, 150]) {
    if (s23Scales[sc].hudOverlaps > 0) throw new Error("HUD overlap detected on S23 Ultra @ " + sc + "%");
    if (s23Scales[sc].hudClipped > 0) throw new Error("HUD clipping detected on S23 Ultra @ " + sc + "%");
  }
  const allZones = [sStart, sAtrium, sShopping, sWorkbench, sFoodCourt, sParking, sS23Action, s23Scales[100]];
  const maxDC = Math.max(...allZones.map(z => z.drawCalls));
  const maxTris = Math.max(...allZones.map(z => z.triangles));
  if (maxDC > 280 || maxTris > 160000) throw new Error("Budget exceeded: maxDC=" + maxDC + " (<=280), maxTris=" + maxTris + " (<=160000)");
} finally {
  server.kill("SIGKILL");
}
process.exit(0);
