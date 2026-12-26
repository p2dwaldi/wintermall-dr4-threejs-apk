import type { InputState } from "../types";

export const BRAND_FREE_CONTROLS = [
  { key: "[L-Stick]", action: "Bewegen" },
  { key: "[R-Stick]", action: "Kamera / Rad-Wahl" },
  { key: "[Leicht]/[Schwer]", action: "Angriff (Halten: Feuerwelle)" },
  { key: "[Rolle]/[Bestätigen]", action: "Ausweichen / Sprung" },
  { key: "[Bumper L/R]", action: "Waffenrad (Zeitlupe) / Nächste" },
  { key: "[Bumper L+R]", action: "360°-Kombo-Finisher (ab 10×)" },
  { key: "[Trigger L/R]", action: "Zielen & Lock-On / Schnellwurf" },
  { key: "[Steuerkreuz]", action: "Menü-Navigation / 2F-Karte" },
  { key: "[Menü]", action: "Pause & Speichern" },
] as const;

const DEADZONE = 0.18;
const MENU_STICK_DEADZONE = 0.45;
const MENU_REPEAT_INITIAL_SEC = 0.28;
const MENU_REPEAT_INTERVAL_SEC = 0.18;
const GM_HOLD_SEC = 0.6;
const CHARGE_HOLD_SEC = 0.45;

function applyRadialDeadzone(x: number, y: number, dz: number): [number, number] {
  const len = Math.hypot(x, y);
  if (len < dz) return [0, 0];
  const scaled = Math.min(1, (len - dz) / (1 - dz));
  const inv = scaled / len;
  return [x * inv, y * inv];
}

function applyCameraCurve(v: number): number {
  const mag = Math.abs(v);
  if (mag < 0.001) return 0;
  return Math.sign(v) * Math.pow(mag, 1.6);
}

type NavDir = "up" | "down" | "left" | "right";

/**
 * 100% Zero-Touch, 100% Zero-Vibration, Brand-Free Controller + Desktop QA Keyboard Input.
 * Wave 37: Full Android WebView / Razer Kishi V2 / Xbox Gamepad support:
 *  - D-Pad buttons 12..15 + Android POV hat axes (axes[6]/axes[7] or axes[9]) + Left Stick (0.45 dz)
 *  - Crisp 180ms menu repeat throttling + rising-edge A/B/Start triggers
 *  - Resting-bias-safe LT/L2 aiming (buttons[6] >= 0.25 OR non-standard analog axis) + R3 Lock-On toggle
 */
export class ControllerInput {
  private keysDown = new Set<string>();
  private prevKeys = new Set<string>();
  private prevButtons: boolean[] = [];
  private prevHat = { up: false, down: false, left: false, right: false };
  private navHeld: Record<NavDir, boolean> = { up: false, down: false, left: false, right: false };
  private navRepeatTimer: Record<NavDir, number> = { up: 0, down: 0, left: 0, right: 0 };
  private gmHoldTimer = 0;
  private gmTriggeredDuringHold = false;
  private heavyHoldTimer = 0;
  private heavyWasDown = false;
  private gamepadConnected = false;
  // Wave 36: Android Chrome Gamepad API guard — ignore uncalibrated right-stick axes stuck near ±1.0 until centered once
  private rightAxisArmed = new Map<number, boolean>();
  // Wave 37: Track resting values for Android hat axes & non-standard trigger axes to avoid false triggers
  private hatAxesArmed = new Map<number, boolean>();
  private ltAxisBaseline = new Map<number, number>();
  private lastPollMs = performance.now();

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Tab"].includes(e.code)) {
      e.preventDefault();
    }
    this.keysDown.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(e.code);
  };

  private readonly onBlur = () => {
    this.keysDown.clear();
    this.gmHoldTimer = 0;
    this.heavyHoldTimer = 0;
    this.heavyWasDown = false;
    this.navHeld = { up: false, down: false, left: false, right: false };
    this.navRepeatTimer = { up: 0, down: 0, left: 0, right: 0 };
  };

  private readonly onGamepadConnected = () => {
    this.gamepadConnected = true;
  };

  private readonly onGamepadDisconnected = () => {
    this.gamepadConnected = false;
  };

  constructor() {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("gamepadconnected", this.onGamepadConnected);
    window.addEventListener("gamepaddisconnected", this.onGamepadDisconnected);
  }

  public isGamepadConnected(): boolean {
    return this.gamepadConnected;
  }

  private stepNavDir(dir: NavDir, isDown: boolean, dt: number): boolean {
    if (!isDown) {
      this.navHeld[dir] = false;
      this.navRepeatTimer[dir] = 0;
      return false;
    }
    if (!this.navHeld[dir]) {
      this.navHeld[dir] = true;
      this.navRepeatTimer[dir] = MENU_REPEAT_INITIAL_SEC;
      return true;
    }
    this.navRepeatTimer[dir] -= dt;
    if (this.navRepeatTimer[dir] <= 0) {
      this.navRepeatTimer[dir] = MENU_REPEAT_INTERVAL_SEC;
      return true;
    }
    return false;
  }

  public poll(): InputState {
    const nowMs = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastPollMs) / 1000));
    this.lastPollMs = nowMs;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp: Gamepad | null = null;
    for (const p of pads) {
      if (p && p.connected && p.mapping === "standard") {
        gp = p;
        break;
      }
    }
    if (!gp) {
      for (const p of pads) {
        if (p && p.connected) {
          gp = p;
          break;
        }
      }
    }
    this.gamepadConnected = gp !== null;

    const btn = (i: number): boolean => (gp && gp.buttons[i] ? gp.buttons[i].pressed || gp.buttons[i].value > 0.45 : false);
    const btnPressed = (i: number): boolean => btn(i) && !this.prevButtons[i];
    const key = (code: string): boolean => this.keysDown.has(code);
    const keyPressed = (code: string): boolean => this.keysDown.has(code) && !this.prevKeys.has(code);

    // Wave 36: Radial analog deadzone (0.18) + Android Chrome non-standard/stuck-axis spin guard
    const rawStickX = gp ? (gp.axes[0] ?? 0) : 0;
    const rawStickY = gp ? (gp.axes[1] ?? 0) : 0;
    let [moveX, moveY] = gp ? applyRadialDeadzone(rawStickX, rawStickY, DEADZONE) : [0, 0];
    let rawAxis2 = 0;
    let rawAxis3 = 0;
    if (gp && gp.axes.length >= 4) {
      const isStandard = gp.mapping === "standard";
      const ax2 = gp.axes[2] ?? 0;
      const ax3 = gp.axes[3] ?? 0;
      if (isStandard) {
        const armed = this.rightAxisArmed.get(gp.index) ?? false;
        if (armed) {
          rawAxis2 = ax2;
          rawAxis3 = ax3;
        } else if (Math.abs(ax2) < 0.45 && Math.abs(ax3) < 0.45) {
          this.rightAxisArmed.set(gp.index, true);
          rawAxis2 = ax2;
          rawAxis3 = ax3;
        }
      } else {
        const armed = this.rightAxisArmed.get(gp.index) ?? false;
        if (armed && Math.abs(ax2) < 0.995) {
          rawAxis2 = ax2;
          rawAxis3 = ax3;
        } else if (Math.abs(ax2) < 0.35 && Math.abs(ax3) < 0.35) {
          this.rightAxisArmed.set(gp.index, true);
        }
      }
    }
    const [rawLookX, rawLookY] = applyRadialDeadzone(rawAxis2, rawAxis3, DEADZONE);
    let lookX = applyCameraCurve(rawLookX);
    let lookY = applyCameraCurve(rawLookY);

    if (key("KeyA")) moveX -= 1;
    if (key("KeyD")) moveX += 1;
    if (key("KeyW")) moveY -= 1;
    if (key("KeyS")) moveY += 1;
    if (key("ArrowLeft") || key("KeyQ")) lookX -= 0.85;
    if (key("ArrowRight") || key("KeyE")) lookX += 0.85;
    if (key("ArrowUp")) lookY -= 0.65;
    if (key("ArrowDown")) lookY += 0.65;

    const moveLen = Math.hypot(moveX, moveY);
    if (moveLen > 1) {
      moveX /= moveLen;
      moveY /= moveLen;
    }

    // Wave 37: Android D-Pad POV hat axes support (axes[6]/axes[7] or axes[9]) alongside standard buttons[12..15]
    let hatUp = false;
    let hatDown = false;
    let hatLeft = false;
    let hatRight = false;
    if (gp) {
      if (gp.axes.length >= 8) {
        const hx = gp.axes[6] ?? 0;
        const hy = gp.axes[7] ?? 0;
        const armed = this.hatAxesArmed.get(gp.index) ?? false;
        if (armed) {
          if (hx < -0.5) hatLeft = true;
          if (hx > 0.5) hatRight = true;
          if (hy < -0.5) hatUp = true;
          if (hy > 0.5) hatDown = true;
        } else if (Math.abs(hx) < 0.25 && Math.abs(hy) < 0.25) {
          this.hatAxesArmed.set(gp.index, true);
        }
      }
      if (!hatUp && !hatDown && !hatLeft && !hatRight && gp.axes.length >= 10) {
        const pov = gp.axes[9] ?? 0;
        // Standard Android Chrome POV hat encoding (resting is > 1.2 or 3.2857; active is -1..+1)
        if (pov >= -1.05 && pov <= 1.05 && Math.abs(pov) > 0.01) {
          if (pov <= -0.85 || pov >= 0.85) hatUp = true;
          else if (pov >= -0.55 && pov <= -0.3) hatRight = true;
          else if (pov >= 0.0 && pov <= 0.28) hatDown = true;
          else if (pov >= 0.58 && pov <= 0.82) hatLeft = true;
        }
      }
    }

    const hatUpPressed = hatUp && !this.prevHat.up;
    const hatDownPressed = hatDown && !this.prevHat.down;
    const hatLeftPressed = hatLeft && !this.prevHat.left;
    const hatRightPressed = hatRight && !this.prevHat.right;
    this.prevHat = { up: hatUp, down: hatDown, left: hatLeft, right: hatRight };

    const navUpDown = btn(12) || hatUp || rawStickY < -MENU_STICK_DEADZONE || key("ArrowUp") || key("KeyW");
    const navDownDown = btn(13) || hatDown || rawStickY > MENU_STICK_DEADZONE || key("ArrowDown") || key("KeyS");
    const navLeftDown = btn(14) || hatLeft || rawStickX < -MENU_STICK_DEADZONE || key("ArrowLeft") || key("KeyA");
    const navRightDown = btn(15) || hatRight || rawStickX > MENU_STICK_DEADZONE || key("ArrowRight") || key("KeyD");

    const menuUpPressed = this.stepNavDir("up", navUpDown, dt);
    const menuDownPressed = this.stepNavDir("down", navDownDown, dt);
    const menuLeftPressed = this.stepNavDir("left", navLeftDown, dt);
    const menuRightPressed = this.stepNavDir("right", navRightDown, dt);

    // Shoulder buttons: LB(4), RB(5), LT(6), RT(7)
    // Wave 37: Resting-bias-safe LT/L2 aiming detection for Android controllers (buttons[6] >= 0.25 OR non-standard axis)
    const lb = btn(4);
    const rb = btn(5);
    let lt = Boolean(gp && gp.buttons[6] && (gp.buttons[6].pressed || gp.buttons[6].value > 0.25));
    if (!lt && gp && gp.mapping !== "standard" && gp.axes.length >= 5) {
      // Some non-standard Android mappings expose LT on axes[4] resting at -1.0 -> +1.0 when pressed
      const ax4 = gp.axes[4] ?? -1;
      if (!this.ltAxisBaseline.has(gp.index)) {
        this.ltAxisBaseline.set(gp.index, ax4);
      }
      const base = this.ltAxisBaseline.get(gp.index) ?? -1;
      if (base < -0.75 && ax4 > -0.35) {
        lt = true;
      } else if (Math.abs(base) < 0.2 && ax4 > 0.35) {
        lt = true;
      }
    }
    const rt = Boolean(gp && gp.buttons[7] && (gp.buttons[7].pressed || gp.buttons[7].value > 0.25));
    const shoulderCount = (lb ? 1 : 0) + (rb ? 1 : 0) + (lt ? 1 : 0) + (rt ? 1 : 0);

    // STRICT GM-Lock trigger: ONLY 0.6s continuous hold of LB+RB+LT+RT
    let gmTogglePressed = false;
    if (lb && rb && lt && rt) {
      this.gmHoldTimer += dt;
      if (this.gmHoldTimer >= GM_HOLD_SEC && !this.gmTriggeredDuringHold) {
        gmTogglePressed = true;
        this.gmTriggeredDuringHold = true;
      }
    } else {
      this.gmHoldTimer = 0;
      this.gmTriggeredDuringHold = false;
    }

    // Charged Heavy Attack (Y / KeyK): holding >= 0.45s and releasing launches Charged Fire Wave!
    const heavyDown = btn(3) || key("KeyK");
    let heavyAttackPressed = false;
    let chargedHeavyReleased = false;
    if (heavyDown) {
      this.heavyHoldTimer += dt;
      this.heavyWasDown = true;
    } else if (this.heavyWasDown) {
      if (this.heavyHoldTimer >= CHARGE_HOLD_SEC) {
        chargedHeavyReleased = true;
      } else {
        heavyAttackPressed = true;
      }
      this.heavyHoldTimer = 0;
      this.heavyWasDown = false;
    }
    const heavyHoldRatio = heavyDown ? Math.min(1, this.heavyHoldTimer / CHARGE_HOLD_SEC) : 0;

    // Suppress weaponWheel / aim / quickThrow while >= 2 shoulder buttons are held (so GM hold & LB+RB stay clean)
    const suppressSingleShoulder = shoulderCount >= 2;
    const rtPressed = rt && !this.prevButtons[7];

    const state: InputState = {
      moveX,
      moveY,
      lookX,
      lookY,
      sprint: btn(10) || key("ShiftLeft") || key("ShiftRight"),
      aim: (!suppressSingleShoulder && lt) || key("KeyC"),
      lockOnTogglePressed: btnPressed(11) || keyPressed("KeyT"),
      lightAttackPressed: btnPressed(2) || keyPressed("KeyJ"),
      heavyAttackPressed,
      chargedHeavyReleased,
      heavyHoldRatio,
      dodgePressed: btnPressed(1) || keyPressed("KeyL"),
      jumpPressed: btnPressed(0) || keyPressed("Space"),
      weaponWheelHeld: (!suppressSingleShoulder && lb) || key("Tab"),
      quickThrowPressed: (!suppressSingleShoulder && rtPressed) || keyPressed("KeyF"),
      specialPressed: (((lb && btnPressed(5)) || (rb && btnPressed(4))) && !lt && !rt) || keyPressed("KeyR"),
      mapTogglePressed: btnPressed(8) || keyPressed("KeyM"),
      raidTogglePressed: keyPressed("KeyQ"),
      pauseTogglePressed: btnPressed(9) || keyPressed("Escape"),
      gmTogglePressed,
      menuUpPressed,
      menuDownPressed,
      menuLeftPressed,
      menuRightPressed,
      menuConfirmPressed: btnPressed(0) || keyPressed("Enter") || keyPressed("Space"),
      menuBackPressed: btnPressed(1) || keyPressed("Backspace") || keyPressed("Escape"),
      floorTogglePressed: btnPressed(3) || keyPressed("KeyG"),
      nextWeaponPressed: (!lb && btnPressed(5)) || keyPressed("BracketRight") || keyPressed("KeyE"),
      prevWeaponPressed: (!rb && btnPressed(4)) || keyPressed("BracketLeft"),
      dpadLeftPressed: btnPressed(14) || hatLeftPressed || keyPressed("Digit1"),
      dpadRightPressed: btnPressed(15) || hatRightPressed || keyPressed("Digit2"),
      useQuickItemPressed: keyPressed("KeyH"),
      healPressed: btnPressed(12) || hatUpPressed || keyPressed("KeyH"),
      cameraModePressed: btnPressed(13) || hatDownPressed || keyPressed("KeyV"),
      gamepadConnected: this.gamepadConnected,
      shoulderCount,
    };

    this.prevKeys = new Set(this.keysDown);
    this.prevButtons = gp
      ? gp.buttons.map((b, idx) => (idx === 6 || idx === 7 ? b.pressed || b.value > 0.25 : b.pressed || b.value > 0.45))
      : [];

    return state;
  }

  public dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("gamepadconnected", this.onGamepadConnected);
    window.removeEventListener("gamepaddisconnected", this.onGamepadDisconnected);
  }
}
