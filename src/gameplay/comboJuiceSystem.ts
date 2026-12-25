import type { ElementType, PlayerProgress } from "../types";

export interface ComboTierInfo {
  threshold: number;
  label: string;
  multiplier: number;
  color: string;
}

export const COMBO_TIERS: readonly ComboTierInfo[] = [
  { threshold: 100, label: "BLACKEST-FRIDAY-LEGENDE", multiplier: 4.0, color: "#ffd27d" },
  { threshold: 50,  label: "SCHNEESTURM-FEGER",       multiplier: 3.0, color: "#38bdf8" },
  { threshold: 25,  label: "LAMETTA-WIRBEL",          multiplier: 2.0, color: "#e11d48" },
  { threshold: 10,  label: "STILLE NACHT",            multiplier: 1.5, color: "#f5d07a" },
];

export interface MedalDef {
  id: string;
  title: string;
  rewardPP: number;
}

export const MEDAL_DEFS: readonly MedalDef[] = [
  { id: "streak_10",    title: "Stille Nacht (10× Serie)",          rewardPP: 250 },
  { id: "streak_25",    title: "Lametta-Wirbel (25× Serie)",        rewardPP: 600 },
  { id: "streak_50",    title: "Schneesturm-Feger (50× Serie)",     rewardPP: 1500 },
  { id: "streak_100",   title: "Blackest-Friday-Legende (100×)",    rewardPP: 3500 },
  { id: "flame_25",     title: "Flammenschwert-Inferno (25 Kills)", rewardPP: 800 },
  { id: "elem_master",  title: "Festtags-Pyrotechniker (4 Elem.)",  rewardPP: 1000 },
  { id: "boss_slayer",  title: "Maniac-Bezwinger",                  rewardPP: 1000 },
  { id: "mall_cleaner", title: "Blackest-Friday-Retter (9 Raids)",  rewardPP: 2500 },
];

export interface JuicePopupEvent {
  text: string;
  color: string;
  ppBonus: number;
}

/**
 * Zero-GC DR4 Kill-Streak, Combo-Bank, Elemental Bonus PP & 8 HMAC-Save-Compatible Medals.
 */
export class ComboJuiceSystem {
  public streakCount = 0;
  public streakTimer = 0;
  public streakMaxTime = 4.0;
  public bankedPP = 0;
  public activeTierLabel = "";
  public activeMultiplier = 1.0;
  public activeTierColor = "#f5d07a";

  private flameKills = 0;
  private elemMask = 0; // bit 0=fire, 1=ice, 2=electric, 3=explosive
  private readonly unlockedSet = new Set<string>();

  public syncFromProgress(progress: PlayerProgress): void {
    this.unlockedSet.clear();
    for (const m of progress.medals) {
      this.unlockedSet.add(m);
    }
  }

  public getTierForStreak(count: number): ComboTierInfo | null {
    for (let i = 0; i < COMBO_TIERS.length; i++) {
      if (count >= COMBO_TIERS[i].threshold) return COMBO_TIERS[i];
    }
    return null;
  }

  public recordCombat(
    progress: PlayerProgress,
    hits: number,
    kills: number,
    element: ElementType,
    weaponId: string,
    bossKilled: string | null,
    completedRaids: number,
    gmCheatsActive: boolean,
    onPopup: (ev: JuicePopupEvent) => void,
    onMedal: (medal: MedalDef) => void
  ): { immediatePP: number; bankedTriggeredPP: number } {
    let immediatePP = 0;
    const bankedTriggeredPP = 0;

    if (hits > 0 && kills === 0 && this.streakCount > 0) {
      this.streakTimer = Math.min(this.streakMaxTime, this.streakTimer + 0.45);
    }

    if (kills > 0) {
      const prevMult = this.activeMultiplier;
      this.streakCount += kills;
      progress.comboCount = this.streakCount;
      if (this.streakCount > progress.bestCombo) {
        progress.bestCombo = this.streakCount;
      }

      this.streakMaxTime = this.streakCount >= 50 ? 3.2 : 4.0;
      this.streakTimer = this.streakMaxTime;

      const tier = this.getTierForStreak(this.streakCount);
      this.activeMultiplier = tier ? tier.multiplier : 1.0;
      this.activeTierLabel = tier ? tier.label : "";
      this.activeTierColor = tier ? tier.color : "#f5d07a";

      if (tier && tier.multiplier > prevMult) {
        onPopup({ text: `${tier.threshold}× ${tier.label} (${tier.multiplier.toFixed(1)}× PP)`, color: tier.color, ppBonus: 0 });
      }

      // Elemental bonus popups & tracking
      let elemBonus = 0;
      if (element === "fire") {
        elemBonus = 35 * kills;
        this.elemMask |= 1;
        if (weaponId === "flammenschwert") this.flameKills += kills;
        onPopup({ text: `FLAMMEN-GRILL! +${elemBonus} PP`, color: "#ff7b29", ppBonus: elemBonus });
      } else if (element === "ice") {
        elemBonus = 35 * kills;
        this.elemMask |= 2;
        onPopup({ text: `SCHOCKFROST! +${elemBonus} PP`, color: "#67e8f9", ppBonus: elemBonus });
      } else if (element === "electric") {
        elemBonus = 40 * kills;
        this.elemMask |= 4;
        onPopup({ text: `LICHTERKETTE! +${elemBonus} PP`, color: "#fde047", ppBonus: elemBonus });
      } else if (element === "explosive") {
        elemBonus = 45 * kills;
        this.elemMask |= 8;
        onPopup({ text: `GESCHENK-KNALLER! +${elemBonus} PP`, color: "#ff4d5a", ppBonus: elemBonus });
      }

      if (kills >= 3) {
        const multiBonus = kills * 40;
        immediatePP += multiBonus;
        onPopup({ text: `${kills}× SCHLAG-SERIE! +${multiBonus} PP`, color: "#ffd27d", ppBonus: multiBonus });
      }

      const baseKillPP = kills * 75 + (bossKilled ? 800 : 0);
      immediatePP += baseKillPP + elemBonus;
      this.bankedPP += Math.round(kills * 45 * this.activeMultiplier);

      // Unlock medals (pause unlock if godMode/oneHitKill active to keep progression honest)
      if (!gmCheatsActive) {
        const tryUnlock = (id: string) => {
          if (this.unlockedSet.has(id)) return;
          const def = MEDAL_DEFS.find(m => m.id === id);
          if (!def) return;
          this.unlockedSet.add(id);
          progress.medals.push(id);
          progress.ppScore += def.rewardPP;
          onMedal(def);
        };
        if (this.streakCount >= 10) tryUnlock("streak_10");
        if (this.streakCount >= 25) tryUnlock("streak_25");
        if (this.streakCount >= 50) tryUnlock("streak_50");
        if (this.streakCount >= 100) tryUnlock("streak_100");
        if (this.flameKills >= 25) tryUnlock("flame_25");
        if (this.elemMask === 0b1111) tryUnlock("elem_master");
        if (bossKilled) tryUnlock("boss_slayer");
        if (completedRaids >= 9) tryUnlock("mall_cleaner");
      }
    }

    return { immediatePP, bankedTriggeredPP };
  }

  public update(
    dt: number,
    progress: PlayerProgress,
    onPopup: (ev: JuicePopupEvent) => void
  ): number {
    if (this.streakCount <= 0) return 0;
    this.streakTimer -= dt;
    if (this.streakTimer <= 0) {
      const bank = this.bankedPP;
      this.streakCount = 0;
      this.streakTimer = 0;
      this.bankedPP = 0;
      this.activeMultiplier = 1.0;
      this.activeTierLabel = "";
      progress.comboCount = 0;
      if (bank > 0) {
        progress.ppScore += bank;
        onPopup({ text: `+${bank.toLocaleString("de-CH")} PP GEBANKT!`, color: "#ffd27d", ppBonus: bank });
      }
      return bank;
    }
    return 0;
  }

  public getTimerRatio(): number {
    if (this.streakCount <= 0 || this.streakMaxTime <= 0) return 0;
    return Math.max(0, Math.min(1, this.streakTimer / this.streakMaxTime));
  }
}
