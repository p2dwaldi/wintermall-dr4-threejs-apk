#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";

const ROOT = "/workspace/wintermall-dr4";
const devServer = spawn("./node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", "4274", "--strictPort"], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"],
});

async function waitForServer(url, ms = 20000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try { const r = await fetch(url); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Server timeout: " + url);
}

const consoleErrors = [];
const pageErrors = [];

try {
  await waitForServer("http://127.0.0.1:4274");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  const page = await browser.newPage({ viewport: { width: 915, height: 412 } });
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (e) => pageErrors.push(String(e)));

  await page.addInitScript(() => {
    const mkBtn = () => ({ pressed: false, touched: false, value: 0 });
    const vpad = {
      id: "S23 Ultra Razer Kishi V2 Virtual Gamepad",
      index: 0,
      connected: true,
      mapping: "standard",
      axes: [0, 0, 0, 0, 0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, mkBtn),
      timestamp: performance.now(),
    };
    window.__VPAD__ = vpad;
    navigator.getGamepads = () => [vpad, null, null, null];
  });

  await page.goto("http://127.0.0.1:4274", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), { timeout: 30000 });
  await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());

  const waitRaf = async (n = 2) => {
    await page.evaluate((count) => new Promise((resolve) => {
      let left = count;
      const tick = () => { if (--left <= 0) resolve(true); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }), n);
  };
  await waitRaf(3);

  const tapBtn = async (idx, val = 1) => {
    await page.evaluate(({ i, v }) => {
      window.__VPAD__.buttons[i] = { pressed: true, touched: true, value: v };
      window.__VPAD__.timestamp = performance.now();
    }, { i: idx, v: val });
    await waitRaf(2);
    await page.evaluate((i) => {
      window.__VPAD__.buttons[i] = { pressed: false, touched: false, value: 0 };
      window.__VPAD__.timestamp = performance.now();
    }, idx);
    await waitRaf(2);
  };

  // === CHECK 1: Start Menu renders Controller Schema + GM-Menü button unclipped at 915x412 ===
  const check1 = await page.evaluate(() => {
    const W = window.innerWidth, H = window.innerHeight;
    const panel = document.querySelector(".wm-panel");
    const svg = document.querySelector("#wm-controller-schema");
    const pr = panel?.getBoundingClientRect();
    const sr = svg?.getBoundingClientRect();
    const btns = Array.from(document.querySelectorAll("#wm-start-menu-list .wm-item")).map(e => e.textContent?.trim() || "");
    const hasGmBtn = btns.some(t => /GM-Menü/i.test(t));
    const svgText = svg ? (svg.textContent || "") : "";
    const hasLT = /LT Zielen/i.test(svgText);
    const hasBrand = /xbox|playstation|nintendo|dualshock|dualsense|joy-con|razer/i.test(panel?.textContent || "");
    return {
      viewport: [W, H],
      panelFits: Boolean(pr && pr.left >= -2 && pr.top >= -2 && pr.right <= W + 2 && pr.bottom <= H + 2),
      svgFits: Boolean(sr && sr.width > 180 && sr.height > 100 && sr.left >= -2 && sr.right <= W + 2 && sr.bottom <= H + 2),
      hasGmBtn,
      hasLT,
      hasBrand,
      startButtons: btns,
      menuIndex: window.__WINTERMALL_QA__.getStats().menuIndex,
    };
  });
  await page.screenshot({ path: ROOT + "/qa_wave37_start_menu.png" });

  // === CHECK 2 & 5: D-Pad Right + Left Stick Right in Start Menu -> A opens GM Menu -> Right in GM -> B returns to Start ===
  await tapBtn(15); // D-Pad Right -> index 1
  const idxAfterRight = await page.evaluate(() => window.__WINTERMALL_QA__.getStats().menuIndex);

  await page.evaluate(() => { window.__VPAD__.axes[0] = 0.85; });
  await waitRaf(2);
  await page.evaluate(() => { window.__VPAD__.axes[0] = 0; });
  await waitRaf(2);
  const idxAfterStick = await page.evaluate(() => window.__WINTERMALL_QA__.getStats().menuIndex);
  const focusedTextBeforeA = await page.evaluate(() => document.querySelector("#wm-start-menu-list .wm-item.active")?.textContent?.trim() || "");

  await tapBtn(0); // A -> opens GM Menu!
  const modeInGM = await page.evaluate(() => window.__WINTERMALL_QA__.getStats().uiMode);
  await tapBtn(15); // Right inside GM Menu -> index 1
  const gmIdxAfterRight = await page.evaluate(() => window.__WINTERMALL_QA__.getStats().menuIndex);
  await page.screenshot({ path: ROOT + "/qa_wave37_gm_menu.png" });

  await tapBtn(1); // B -> returns cleanly to Start Menu!
  const modeAfterGmB = await page.evaluate(() => window.__WINTERMALL_QA__.getStats().uiMode);

  // === CHECK 3: Enter gameplay -> Open Pause Menu (Start=9) -> Right twice -> Manuell speichern -> Press A -> Saves + Green Toast! ===
  await tapBtn(0); // A on Start Menu index 0 ("Neues Spiel starten")
  const modePlaying = await page.evaluate(() => window.__WINTERMALL_QA__.getStats().uiMode);

  await tapBtn(9); // Start button -> Pause Menu
  const modePause = await page.evaluate(() => window.__WINTERMALL_QA__.getStats().uiMode);

  await tapBtn(15); // Right -> index 1
  await tapBtn(15); // Right -> index 2 ("Manuell speichern (HMAC-SHA-256)")
  const pauseFocusInfo = await page.evaluate(() => {
    const active = document.querySelector(".wm-panel .wm-item.active");
    return {
      menuIndex: window.__WINTERMALL_QA__.getStats().menuIndex,
      activeText: active?.textContent?.trim() || "",
      actionAttr: active?.getAttribute("data-action") || "",
    };
  });

  await page.evaluate(() => localStorage.removeItem("wintermall_dr4_v2_sandro_walder_manual"));
  await tapBtn(0); // A -> triggers Manuell speichern!
  await page.waitForTimeout(350);
  await waitRaf(2);

  const check3Save = await page.evaluate(() => {
    const raw = localStorage.getItem("wintermall_dr4_v2_sandro_walder_manual");
    const parsed = raw ? JSON.parse(raw) : null;
    const toastEl = document.querySelector(".wm-toast");
    const toastVisible = Boolean(toastEl && getComputedStyle(toastEl).display !== "none");
    return {
      manualSaveExists: Boolean(parsed && parsed.data && parsed.data.slotType === "manual" && parsed.signature),
      savedAt: parsed?.data?.savedAt || null,
      toastVisible,
      toastText: toastEl?.textContent || "",
    };
  });

  await tapBtn(1); // B -> resume playing

  // === CHECK 4: Hold LT (buttons[6].value = 0.9) -> Aiming + Target Lock-On ===
  await page.evaluate(() => {
    window.__VPAD__.buttons[6] = { pressed: false, touched: true, value: 0.9 };
    window.__VPAD__.timestamp = performance.now();
  });
  await waitRaf(5);

  let check4Aim = await page.evaluate(() => {
    const st = window.__WINTERMALL_QA__.getStats();
    const reticle = document.querySelector("#wm-aim-reticle");
    const lockEl = document.querySelector("#wm-lock-marker");
    return {
      aiming: st.aiming,
      lockedTargetId: st.lockedTargetId,
      aimReticleVisible: st.aimReticleVisible,
      reticleDisplay: reticle ? getComputedStyle(reticle).display : "missing",
      lockMarkerDisplay: lockEl ? getComputedStyle(lockEl).display : "missing",
      activeZombies: st.activeZombies,
    };
  });

  if (!check4Aim.lockedTargetId) {
    await page.evaluate(() => { window.__VPAD__.axes[2] = 0.65; });
    for (let step = 0; step < 18; step++) {
      await waitRaf(3);
      const st = await page.evaluate(() => window.__WINTERMALL_QA__.getStats());
      if (st.lockedTargetId) break;
    }
    await page.evaluate(() => { window.__VPAD__.axes[2] = 0; });
    await waitRaf(3);
    check4Aim = await page.evaluate(() => {
      const st = window.__WINTERMALL_QA__.getStats();
      const reticle = document.querySelector("#wm-aim-reticle");
      const lockEl = document.querySelector("#wm-lock-marker");
      return {
        aiming: st.aiming,
        lockedTargetId: st.lockedTargetId,
        aimReticleVisible: st.aimReticleVisible,
        reticleDisplay: reticle ? getComputedStyle(reticle).display : "missing",
        lockMarkerDisplay: lockEl ? getComputedStyle(lockEl).display : "missing",
        activeZombies: st.activeZombies,
      };
    });
  }

  await page.screenshot({ path: ROOT + "/qa_wave37_aim_lockon.png" });
  await page.evaluate(() => { window.__VPAD__.buttons[6] = { pressed: false, touched: false, value: 0 }; });

  const report = {
    check1_startMenuSchemaAndGM: check1,
    check2_controllerNav: { idxAfterRight, idxAfterStick, focusedTextBeforeA, modeInGM, gmIdxAfterRight, modeAfterGmB },
    check3_manualSave: { modePlaying, modePause, pauseFocusInfo, ...check3Save },
    check4_aimLockOn: check4Aim,
    consoleErrors,
    pageErrors,
  };
  console.log(JSON.stringify(report, null, 2));

  const allPass =
    check1.panelFits &&
    check1.svgFits &&
    check1.hasGmBtn &&
    check1.hasLT &&
    !check1.hasBrand &&
    idxAfterRight === 1 &&
    idxAfterStick === 2 &&
    modeInGM === "gm" &&
    gmIdxAfterRight === 1 &&
    modeAfterGmB === "start" &&
    modePlaying === "playing" &&
    modePause === "pause" &&
    pauseFocusInfo.actionAttr === "save-manual" &&
    check3Save.manualSaveExists &&
    check3Save.toastVisible &&
    check4Aim.aiming === true &&
    check4Aim.aimReticleVisible === true &&
    Boolean(check4Aim.lockedTargetId) &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0;

  console.log("WAVE37_ALL_PASS:", allPass);
  await browser.close();
  devServer.kill();
  process.exit(allPass ? 0 : 1);
} catch (err) {
  console.error("QA SCRIPT ERROR:", err);
  devServer.kill();
  process.exit(1);
}
