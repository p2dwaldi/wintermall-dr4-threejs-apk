#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w14_live";
fs.mkdirSync(TMP, { recursive: true });

const server = spawn("./node_modules/.bin/vite", ["preview", "--host", "127.0.0.1", "--port", "4196", "--strictPort"], {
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
  await waitForServer("http://127.0.0.1:4196");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4196", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), { timeout: 90000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(500);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const saveAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testSaveRoundtrip());
  const w12Audit = await page.evaluate(() => window.__WINTERMALL_QA__.testWave12Systems());
  const w13Audit = await page.evaluate(() => window.__WINTERMALL_QA__.testWave13Systems());
  const w14Audit = await page.evaluate(() => window.__WINTERMALL_QA__.testWave14Systems());

  const gmLock = await page.evaluate(() => {
    window.__WINTERMALL_QA__.setPlayerId("guest_player");
    const guestOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setPlayerId("sandro_walder");
    const ownerOpen = window.__WINTERMALL_QA__.setMode("gm");
    window.__WINTERMALL_QA__.setMode("playing");
    return { guestOpen, ownerOpen };
  });

  const zonesToCheck = [
    ["atrium", "EG"],
    ["atrium", "OG1"],
    ["santa_plaza", "EG"],
    ["food_court", "EG"],
    ["medieval_wing", "EG"],
    ["security_shelter", "EG"],
    ["shopping_gallery", "EG"],
    ["parking_lot", "EG"],
    ["biohazard_checkpoint", "EG"],
    ["doomsday_bunker", "EG"],
    ["radar_armored_convoy", "EG"],
    ["ferris_wheel_ruin", "EG"],
    ["backhouse_corridor", "EG"],
    ["loading_dock", "EG"],
    ["ug_garage", "UG"],
    ["ug_utility", "UG"],
    ["ug_warehouse", "UG"],
    ["ug_secret_stash", "UG"],
  ];

  const zoneBudgets = {};
  let maxDC = 0;
  let maxTris = 0;
  const budgetViolations = [];

  for (const [z, fl] of zonesToCheck) {
    await page.evaluate(([zone, floor]) => {
      window.__WINTERMALL_QA__.setMode("playing");
      return window.__WINTERMALL_QA__.teleport(zone, floor);
    }, [z, fl]);
    await page.waitForTimeout(160);
    const st2 = await page.evaluate(() => window.__WINTERMALL_QA__.getStats());
    const key = fl === "OG1" ? z + "_OG1" : z;
    zoneBudgets[key] = { dc: st2.drawCalls, tris: st2.triangles };
    if (st2.drawCalls > maxDC) maxDC = st2.drawCalls;
    if (st2.triangles > maxTris) maxTris = st2.triangles;
    if (st2.drawCalls > 280 || st2.triangles > 160000) {
      budgetViolations.push({ zone: key, dc: st2.drawCalls, tris: st2.triangles });
    }
  }

  // Panel 1: Combat with Elemental Ribbon Trail + Blood Decals + Shop Hero UFO Display
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w14_atrium_combat"));
  await page.waitForTimeout(320);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p1_w14_combat_shop.png") });

  // Panel 2: Biohazard Checkpoint vs boss_bio_bauer in Falling Snow
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w14_bio_bauer"));
  await page.waitForTimeout(320);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p2_w14_bio_bauer.png") });

  // Panel 3: Radar/Convoy vs boss_goldzahn_grigor with goldbar_hammer
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w14_goldzahn_grigor"));
  await page.waitForTimeout(320);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p3_w14_goldzahn_grigor.png") });

  // S23 Ultra 915x412 HUD Audit @ 100 / 125 / 150% + Panel 4: Improved-Lit UG Warehouse
  await page.setViewportSize({ width: 915, height: 412 });
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w14_ug_warehouse"));
  await page.waitForTimeout(260);

  const hudAuditS23 = {};
  for (const sc of [100, 125, 150]) {
    await page.evaluate((s) => window.__WINTERMALL_QA__.setScale(s), sc);
    await page.waitForTimeout(140);
    hudAuditS23[sc] = await page.evaluate(() => {
      const hasBrWall = Boolean(document.querySelector(".wm-br"));
      const text = document.body.innerText || "";
      const hasEszett = text.includes("ß");
      const vw = window.innerWidth, vh = window.innerHeight;
      const cards = [...document.querySelectorAll(".wm-tl, .wm-tr, .wm-bl, .wm-bc")].filter(
        (el) => getComputedStyle(el).display !== "none" && el.getBoundingClientRect().width > 2
      );
      let overlaps = 0;
      let clips = 0;
      let hudArea = 0;
      const rects = cards.map((el) => el.getBoundingClientRect());
      for (const r of rects) {
        hudArea += r.width * r.height;
        if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) clips++;
      }
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i], b = rects[j];
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 2 && oy > 2) overlaps++;
        }
      }
      const freeViewPct = Number((((vw * vh - hudArea) / (vw * vh)) * 100).toFixed(1));
      return { hasBrWall, hasEszett, overlaps, clips, freeViewPct };
    });
  }

  await page.evaluate(() => {
    window.__WINTERMALL_QA__.setScale(100);
    window.__WINTERMALL_QA__.setShowcaseAngle("w14_ug_warehouse");
  });
  await page.waitForTimeout(260);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_w14_ug_s23.png") });

  await browser.close();

  const pyCode = [
    "from PIL import Image, ImageDraw",
    "W, H = 960, 540",
    "canvas = Image.new(\"RGB\", (W*2, H*2), (14, 18, 28))",
    "panels = [",
    "  (\"/tmp/wintermall_qa_w14_live/p1_w14_combat_shop.png\", \"1. Kampf-VFX · Elementar-Ribbon, Blut-Decals & Area-51 UFO-Display\", (0, 0)),",
    "  (\"/tmp/wintermall_qa_w14_live/p2_w14_bio_bauer.png\", \"2. Biohazard-Checkpoint · Boss Bio-Bauer im Schneetreiben\", (W, 0)),",
    "  (\"/tmp/wintermall_qa_w14_live/p3_w14_goldzahn_grigor.png\", \"3. Radar-Konvoi · Boss Goldzahn-Grigor + Goldbarren-Hammer\", (0, H)),",
    "  (\"/tmp/wintermall_qa_w14_live/p4_w14_ug_s23.png\", \"4. UG-Hochregallager (Licht-Lift) · S23 Ultra 915x412 Minimal-HUD\", (W, H)),",
    "]",
    "draw = ImageDraw.Draw(canvas)",
    "for p, lbl, (ox, oy) in panels:",
    "  im = Image.open(p).convert(\"RGB\").resize((W, H), Image.LANCZOS)",
    "  canvas.paste(im, (ox, oy))",
    "  draw.rectangle([ox, oy, ox + W, oy + 26], fill=(12, 16, 26))",
    "  draw.text((ox + 10, oy + 6), lbl, fill=(255, 210, 125))",
    "canvas.save(\"/workspace/wintermall-dr4/qa_wave14_contact_sheet.jpg\", quality=88)",
  ].join("\n");
  fs.writeFileSync("/tmp/compose_w14.py", pyCode);
  execSync("python3 /tmp/compose_w14.py");

  const report = {
    modelsOk,
    consoleErrors,
    pageErrors,
    sceneAudit,
    zeroCheck,
    saveAudit,
    gmLock,
    w12Audit,
    w13Audit,
    w14Audit,
    maxDC,
    maxTris,
    budgetViolations,
    zoneBudgets,
    hudAuditS23,
  };
  console.log(JSON.stringify(report, null, 2));

  const allMinigamesOk = Object.values(w13Audit.minigamesOk).every(Boolean);
  const hardPass =
    modelsOk &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    sceneAudit.transmissionCount === 0 &&
    sceneAudit.weaponCount === 23 &&
    sceneAudit.loadedHeroWeaponGLBs === 23 &&
    zeroCheck.touchElementsCount === 0 &&
    !zeroCheck.hasVibrationCalls &&
    zeroCheck.brandNamesInUI.length === 0 &&
    !gmLock.guestOpen &&
    gmLock.ownerOpen &&
    saveAudit.autosaveOk &&
    saveAudit.manualOk &&
    saveAudit.tamperRejected &&
    saveAudit.versionRejected &&
    saveAudit.nanRejected &&
    w12Audit.armorEquipOk &&
    w12Audit.drCappedAt40 &&
    w12Audit.quickslotCycleOk &&
    w12Audit.zoneClearOk &&
    w12Audit.gmFunToysOk &&
    w12Audit.exteriorCulledIndoors &&
    w13Audit.ugCullOk &&
    w13Audit.plowMounted &&
    w13Audit.mowerMounted &&
    allMinigamesOk &&
    w14Audit.has3SigWeapons &&
    w14Audit.hasBioBauer &&
    w14Audit.hasGoldzahnGrigor &&
    w14Audit.hitstopOk &&
    w14Audit.cameraPunchOk &&
    w14Audit.cinemaVfxOk &&
    w14Audit.extSnowCount === 280 &&
    w14Audit.ugSnowCount === 0 &&
    w14Audit.godModeProtected &&
    w14Audit.defeatOverlayActive &&
    w14Audit.respawnOk &&
    budgetViolations.length === 0 &&
    [100, 125, 150].every((s) => !hudAuditS23[s].hasBrWall && !hudAuditS23[s].hasEszett && hudAuditS23[s].overlaps === 0 && hudAuditS23[s].clips === 0 && hudAuditS23[s].freeViewPct >= 88.0);

  if (!hardPass) {
    console.error("WAVE 14 HARD QA GATE FAILED!");
    process.exit(1);
  }
  console.log("WAVE 14 HARD QA GATE: 100% PASS!");
} finally {
  server.kill("SIGTERM");
}
