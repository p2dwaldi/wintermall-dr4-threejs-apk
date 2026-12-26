#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w15a_live";
fs.mkdirSync(TMP, { recursive: true });

const server = spawn("./node_modules/.bin/vite", ["preview", "--host", "127.0.0.1", "--port", "4197", "--strictPort"], {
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
  await waitForServer("http://127.0.0.1:4197");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4197", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), { timeout: 90000 });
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

  const anaAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testAnaQuestAndToggle());

  // Panel 1: Ana at her secret OG1 VIP Balcony Lounge
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("ana_vip_lounge_w15a"));
  await page.waitForTimeout(320);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p1_ana_vip_lounge.png") });

  // Panel 2: Ana fighting alongside Hank unleashing her Phoenix-Salve fire burst
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("ana_phoenix_combat_w15a"));
  await page.waitForTimeout(260);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p2_ana_phoenix_combat.png") });

  // Panel 3: Pause Menu showing Begleiter: Ana [EIN]
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("ana_pause_toggle_w15a"));
  await page.waitForTimeout(240);
  const pauseHasAnaToggle = await page.evaluate(() => (document.body.innerText || "").includes("Begleiter: Ana [EIN]"));
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p3_ana_pause_toggle.png") });

  // S23 Ultra 915x412 HUD Audit @ 100 / 125 / 150% + Panel 4: Ana relaxing in security_shelter Player Quarters
  await page.setViewportSize({ width: 915, height: 412 });
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("ana_safehouse_w15a"));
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
    window.__WINTERMALL_QA__.setShowcaseAngle("ana_safehouse_w15a");
  });
  await page.waitForTimeout(260);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_ana_safehouse_s23.png") });

  await browser.close();

  const pyCode = [
    "from PIL import Image, ImageDraw",
    "W, H = 960, 540",
    "canvas = Image.new(\"RGB\", (W*2, H*2), (14, 18, 28))",
    "panels = [",
    "  (\"/tmp/wintermall_qa_w15a_live/p1_ana_vip_lounge.png\", \"1. Geheime OG1 VIP-Lounge · 3D-Ana-NPC (Stehlampe & Funk-Antenne)\", (0, 0)),",
    "  (\"/tmp/wintermall_qa_w15a_live/p2_ana_phoenix_combat.png\", \"2. Begleiter-Kampf · Ana zündet ihre Phoenix-Salve neben Hank\", (W, 0)),",
    "  (\"/tmp/wintermall_qa_w15a_live/p3_ana_pause_toggle.png\", \"3. Pause-Menü · Controller-Toggle: Begleiter: Ana [EIN / AUS]\", (0, H)),",
    "  (\"/tmp/wintermall_qa_w15a_live/p4_ana_safehouse_s23.png\", \"4. Spieler-Quartier (Schutzraum) · Ana im Ruhemodus · S23 Ultra 915x412\", (W, H)),",
    "]",
    "draw = ImageDraw.Draw(canvas)",
    "for p, lbl, (ox, oy) in panels:",
    "  im = Image.open(p).convert(\"RGB\").resize((W, H), Image.LANCZOS)",
    "  canvas.paste(im, (ox, oy))",
    "  draw.rectangle([ox, oy, ox + W, oy + 26], fill=(12, 16, 26))",
    "  draw.text((ox + 10, oy + 6), lbl, fill=(255, 210, 125))",
    "canvas.save(\"/workspace/wintermall-dr4/qa_wave15a_contact_sheet.jpg\", quality=88)",
  ].join("\n");
  fs.writeFileSync("/tmp/compose_w15a.py", pyCode);
  execSync("python3 /tmp/compose_w15a.py");

  const report = {
    modelsOk,
    consoleErrors,
    pageErrors,
    sceneAudit,
    zeroCheck,
    saveAudit,
    gmLock,
    anaAudit,
    pauseHasAnaToggle,
    maxDC,
    maxTris,
    budgetViolations,
    zoneBudgets,
    hudAuditS23,
  };
  console.log(JSON.stringify(report, null, 2));

  const hardPass =
    modelsOk &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    sceneAudit.transmissionCount === 0 &&
    zeroCheck.touchElementsCount === 0 &&
    !zeroCheck.hasVibrationCalls &&
    zeroCheck.brandNamesInUI.length === 0 &&
    !gmLock.guestOpen &&
    gmLock.ownerOpen &&
    saveAudit.autosaveOk &&
    saveAudit.manualOk &&
    saveAudit.tamperRejected &&
    anaAudit.glbLoaded &&
    anaAudit.questStarted &&
    anaAudit.stageAfterTalk === 1 &&
    anaAudit.j1 &&
    anaAudit.j2 &&
    anaAudit.stageAfterJammers === 2 &&
    anaAudit.bossDefeated &&
    anaAudit.stageAfterBoss === 3 &&
    anaAudit.unlockedAfterBoss &&
    anaAudit.activeAfterBoss &&
    anaAudit.togOffActive === false &&
    anaAudit.posWhenOff[0] === -26.5 &&
    anaAudit.posWhenOff[2] === 26.5 &&
    anaAudit.togOnActive === true &&
    anaAudit.saveOk &&
    anaAudit.tamperRejected &&
    anaAudit.phoenixShots >= 1 &&
    pauseHasAnaToggle &&
    budgetViolations.length === 0 &&
    [100, 125, 150].every((s) => !hudAuditS23[s].hasBrWall && !hudAuditS23[s].hasEszett && hudAuditS23[s].overlaps === 0 && hudAuditS23[s].clips === 0 && hudAuditS23[s].freeViewPct >= 88.0);

  if (!hardPass) {
    console.error("WAVE 15A HARD QA GATE FAILED!");
    process.exit(1);
  }
  console.log("WAVE 15A HARD QA GATE: 100% PASS!");
} finally {
  server.kill("SIGTERM");
}
