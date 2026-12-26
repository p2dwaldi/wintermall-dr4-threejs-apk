import type { DynamicMallEvent, RaidQuest, ZoneId } from "../types";

const DYNAMIC_EVENTS_TEMPLATE: Omit<DynamicMallEvent, "active" | "completed" | "triggeredAt">[] = [
  {
    id: "evt_blackest_friday_stampede",
    title: "BLACKEST-FRIDAY-STAMPEDE: 90 %-RÄUMUNGSVERKAUF!",
    zone: "shopping_gallery",
    floor: "EG",
    bossName: "Filialleiter «Rabatt-Rainer»",
    bossArchetype: "retail_clerk",
    paAnnouncement: "MALL-PA: Achtung Kundschaft! 90 % Räumungsverkauf in der Shopping Gallery — Filialleiter Rabatt-Rainer dreht völlig durch!",
    radioCallout: "FUNK: Hank, in der Ost-Galerie bricht gerade eine Stampede los! Ausschalten bevor sie das Atrium fluten!",
    pos: [38, 0, 0],
    rewardPP: 1400,
  },
  {
    id: "evt_food_court_oven",
    title: "FOOD-COURT-KETTENREAKTION: HEISSER OFEN!",
    zone: "food_court",
    floor: "EG",
    bossName: "Chefkoch «Flammen-Gino»",
    bossArchetype: "food_chef",
    iceWeakness: true,
    paAnnouncement: "MALL-PA: Feueralarm im West-Food-Court! Chefkoch Flammen-Gino grillt alles — Tipp: Eis-Waffen wirken 1.6× stärker!",
    radioCallout: "FUNK: Der Ofen im Food Court explodiert gleich! Schnapp dir eine Eis-Kombiwaffe gegen Flammen-Gino!",
    pos: [-38, 0, 0],
    rewardPP: 1600,
  },
  {
    id: "evt_toy_emporium_ambush",
    title: "TOY-EMPORIUM-HINTERHALT & OG1-GESCHENKREGEN",
    zone: "santa_plaza",
    floor: "OG1",
    bossName: "Ober-Elf «Spielzeug-Tüftler Tobi»",
    bossArchetype: "santa_elf",
    paAnnouncement: "MALL-PA: Sonderaktion auf OG1 beim Toy Emporium! Ober-Elf Spielzeug-Tüftler Tobi wirft explosive Geschenke ins Atrium!",
    radioCallout: "FUNK: Hoch über die Rolltreppe auf OG1 — Tobi terrorisiert die Galerie von oben!",
    pos: [0, 5.5, -21],
    rewardPP: 1800,
  },
  {
    id: "evt_ext_quarantine_breakout",
    title: "QUARANTAENE-AUSBRUCH",
    zone: "biohazard_checkpoint",
    floor: "EG",
    bossName: "Bio-Bauer «Dekon-Kommandant»",
    bossArchetype: "boss_bio_bauer",
    paAnnouncement: "MALL-PA: BIOHAZARD-CHECKPOINT SUED DURCHBROCHEN! Quarantaene-Schleuse im Schneesturm sichern!",
    radioCallout: "FUNK: Raus ueber den Parkplatz zum Biohazard-Checkpoint — Dekon-Kommandant bricht durch!",
    pos: [-16, 0, 96],
    rewardPP: 1900,
  },
  {
    id: "evt_ext_bunker_backup_power",
    title: "BUNKER-NOTSTROM",
    zone: "doomsday_bunker",
    floor: "EG",
    bossName: "Prepper-Veteran «Schott-Sigi»",
    bossArchetype: "brute",
    iceWeakness: true,
    paAnnouncement: "MALL-PA: DOOMSDAY-BUNKER WEST MELDET STROMAUSFALL! Notstrom-Tor sichern, schwere Horde!",
    radioCallout: "FUNK: Westlich vom Parkplatz beim Beton-Bunker — Schott-Sigi blockiert den Generator!",
    pos: [-50, 0, 84],
    rewardPP: 2100,
  },
  {
    id: "evt_ext_vault_heist",
    title: "GELDTRANSPORTER-UEBERFALL",
    zone: "radar_armored_convoy",
    floor: "EG",
    bossName: "Goldzahn-Grigor «Tresor-Boss»",
    bossArchetype: "boss_goldzahn_grigor",
    paAnnouncement: "MALL-PA: GELDTRANSPORTER BEI DEN RADARKUPPELN GEKIPPT! Goldbarren gegen Pluenderer-Horde sichern!",
    radioCallout: "FUNK: Oestlich vom Parkplatz bei den Radarkuppeln — Panzer-Paul bewacht den offenen Transporter!",
    pos: [22, 0, 86],
    rewardPP: 2200,
  },
  {
    id: "evt_delivery_ramp_breach",
    title: "LADERAMPEN-DURCHBRUCH",
    zone: "loading_dock",
    floor: "EG",
    bossName: "Laderampen-Vorarbeiter «Paletten-Paule»",
    bossArchetype: "zombie_warehouse_boss",
    paAnnouncement: "MALL-PA: ANLIEFERUNG TOR 2 DURCHBROCHEN! Paletten-Paule fuehrt die Lager-Horde an!",
    radioCallout: "FUNK: An der West-Laderampe steht das Rolltor offen — Paletten-Paule blockiert die Rampe!",
    pos: [-64, 0, 30],
    rewardPP: 2150,
  },
  {
    id: "evt_secret_ana_signal",
    title: "GEHEIMES FUNKSIGNAL: ANAS VIP-LOUNGE",
    zone: "atrium",
    floor: "OG1",
    bossName: "Signal-Störer «Kabel-Kurt»",
    bossArchetype: "security_guard",
    paAnnouncement: "FUNK-NOTRUF (OG1): Verstecktes Signal in der VIP-Aussichts-Lounge entdeckt — Störsender ausschalten!",
    radioCallout: "ANA: «Ändli eine mit Plan! Zwei Störsänder blockiered mis Signal — ich gib dir Deckig mit de Phoenix-Salve!»",
    pos: [15.8, 5.5, -14.2],
    rewardPP: 1850,
  },
  {
    id: "evt_ug_garage_blackout",
    title: "TIEFGARAGEN-BLACKOUT B1",
    zone: "ug_garage",
    floor: "UG",
    bossName: "Wachchef «Starkstrom-Stani»",
    bossArchetype: "zombie_vault_guard",
    paAnnouncement: "MALL-PA: NOTSTROM IN TIEFGARAGE B1 FLACKERT! Sicherung gegen Tresor-Wachen halten!",
    radioCallout: "FUNK: Unten in Tiefgarage B1 im roten Notlicht — Starkstrom-Stani greift an!",
    pos: [4, -5.5, 8],
    rewardPP: 2300,
  },
  {
    id: "evt_ug_blackout",
    title: "MITTERNACHTS-STROMAUSFALL IM UG",
    zone: "ug_utility",
    floor: "UG",
    bossName: "Technik-Wart «Kurzschluss-Karl»",
    bossArchetype: "security_guard",
    paAnnouncement: "MALL-PA: MITTERNACHTS-STROMAUSFALL im UG-Technik-Keller! Rotes Notlicht aktiv — 3 Sicherungskästen sofort reaktivieren!",
    radioCallout: "FUNK: Hank, unten im Technik-Keller sind alle Sicherungen geflogen! Hau die drei Kästen wieder rein, dann gibt es den vollen Generator-Boost!",
    pos: [-14, -4.5, 44],
    rewardPP: 1500,
  },
  {
    id: "evt_ferris_flare",
    title: "RIESENRAD-SIGNALFEUER: 30s HORDE!",
    zone: "parking_lot",
    floor: "EG",
    bossName: "Rummel-Schlaeger «Gondel-Gustav»",
    bossArchetype: "brute",
    paAnnouncement: "MALL-PA: SIGNALFEUER am Aussen-Riesenrad gezündet! Massive Horden-Bewegung im Schnee — 30 Sekunden Stellung halten!",
    radioCallout: "FUNK: Die Rakete steht am Himmel! Bleib bei Ana am Riesenrad und halt 30 Sekunden durch — danach wartet seltene Munition und Adrenalin!",
    pos: [4, 0, 86],
    rewardPP: 2000,
  },
];

const INITIAL_QUESTS: Omit<RaidQuest, "progress" | "completed">[] = [
  {
    id: "q1_atrium_tree",
    title: "Blutiger Christbaum",
    zone: "atrium",
    description: "Säubere das Rotunda-Atrium rund um den Riesen-Christbaum (6 Kills).",
    targetCount: 6,
    rewardPP: 350,
    kind: "kills",
  },
  {
    id: "q2_santa_plaza",
    title: "Elfen-Aufstand",
    zone: "santa_plaza",
    description: "Räume Santa's Winter Plaza von tollwütigen Weihnachtselfen (8 Kills).",
    targetCount: 8,
    rewardPP: 450,
    kind: "kills",
  },
  {
    id: "q3_food_court",
    title: "Küchenschlacht",
    zone: "food_court",
    description: "Beende das Chaos im Festive Food Court (8 Kills).",
    targetCount: 8,
    rewardPP: 450,
    kind: "kills",
  },
  {
    id: "q4_medieval_wing",
    title: "Ritterrüstung-Raubzug",
    zone: "medieval_wing",
    description: "Besiege untote Reenactors im Medieval Christmas Wing (7 Kills).",
    targetCount: 7,
    rewardPP: 500,
    kind: "kills",
  },
  {
    id: "q5_security_shelter",
    title: "Schutzraum sichern",
    zone: "security_shelter",
    description: "Sichere den Security & Shelter Hub für Überlebende (6 Kills).",
    targetCount: 6,
    rewardPP: 450,
    kind: "kills",
  },
  {
    id: "q6_shopping_gallery",
    title: "Blackest Friday Rush",
    zone: "shopping_gallery",
    description: "Stoppe den Ansturm in der Shopping & Arcade Gallery (8 Kills).",
    targetCount: 8,
    rewardPP: 500,
    kind: "kills",
  },
  {
    id: "q7_elemental_chaos",
    title: "Elementar-Feuerwerk",
    zone: "atrium",
    description: "Erziele 6 Elementar-Kills mit Feuer-, Eis- oder Blitz-Kombiwaffen.",
    targetCount: 6,
    rewardPP: 600,
    kind: "elemental",
  },
  {
    id: "q8_boss_santa",
    title: "Maniac: Irrer Weihnachtsmann",
    zone: "santa_plaza",
    description: "Besiege den Maniac-Boss in Santa's Winter Plaza.",
    targetCount: 1,
    rewardPP: 1200,
    kind: "boss",
  },
  {
    id: "q9_boss_knight",
    title: "Maniac: Schwarzer Ritter",
    zone: "medieval_wing",
    description: "Besiege den Schwarzen Ritter im Medieval Christmas Wing.",
    targetCount: 1,
    rewardPP: 1500,
    kind: "boss",
  },
];

export class RaidQuestSystem {
  private quests: RaidQuest[];
  private events: DynamicMallEvent[];

  constructor() {
    this.quests = INITIAL_QUESTS.map(q => ({ ...q, progress: 0, completed: false }));
    this.events = DYNAMIC_EVENTS_TEMPLATE.map(e => ({ ...e, active: false, completed: false, triggeredAt: 0 }));
  }

  public getDynamicEvents(): DynamicMallEvent[] {
    return this.events;
  }

  public getActiveEvent(): DynamicMallEvent | null {
    return this.events.find(e => e.active && !e.completed) ?? null;
  }

  public triggerNextEvent(elapsedSec: number): DynamicMallEvent | null {
    if (this.getActiveEvent()) return null;
    const next = this.events.find(e => !e.completed && !e.active);
    if (!next) return null;
    next.active = true;
    next.triggeredAt = elapsedSec;
    return next;
  }

  public completeEventByBossName(bossName: string): DynamicMallEvent | null {
    const active = this.getActiveEvent();
    if (!active) return null;
    if (bossName.includes(active.bossName) || active.bossName.includes(bossName)) {
      active.active = false;
      active.completed = true;
      return active;
    }
    return null;
  }

  public getQuests(): RaidQuest[] {
    return this.quests;
  }

  public getActiveQuest(): RaidQuest | null {
    return this.quests.find(q => !q.completed) ?? null;
  }

  public getCompletedCount(): number {
    return this.quests.filter(q => q.completed).length;
  }

  public recordCombat(
    zone: ZoneId,
    kills: number,
    elementalKills: number,
    bossKilled: string | null
  ): { newlyCompleted: RaidQuest[]; rewardPP: number } {
    const newlyCompleted: RaidQuest[] = [];
    let rewardPP = 0;

    for (const q of this.quests) {
      if (q.completed) continue;
      let delta = 0;
      if (q.kind === "kills" && q.zone === zone && kills > 0) {
        delta = kills;
      } else if (q.kind === "elemental" && elementalKills > 0) {
        delta = elementalKills;
      } else if (q.kind === "boss" && bossKilled) {
        const lower = bossKilled.toLowerCase();
        if (q.id === "q8_boss_santa" && (lower.includes("santa") || lower.includes("weihnacht"))) {
          delta = 1;
        } else if (q.id === "q9_boss_knight" && (lower.includes("knight") || lower.includes("ritter"))) {
          delta = 1;
        }
      }

      if (delta > 0) {
        q.progress = Math.min(q.targetCount, q.progress + delta);
        if (q.progress >= q.targetCount) {
          q.completed = true;
          newlyCompleted.push(q);
          rewardPP += q.rewardPP;
        }
      }
    }

    return { newlyCompleted, rewardPP };
  }

  public exportProgress(): Record<string, { progress: number; completed: boolean }> {
    const out: Record<string, { progress: number; completed: boolean }> = {};
    for (const q of this.quests) {
      out[q.id] = { progress: q.progress, completed: q.completed };
    }
    return out;
  }

  public importProgress(saved: Record<string, { progress: number; completed: boolean }>): void {
    for (const q of this.quests) {
      const s = saved[q.id];
      if (s) {
        q.progress = Math.min(q.targetCount, Math.max(0, s.progress));
        q.completed = Boolean(s.completed);
      } else {
        q.progress = 0;
        q.completed = false;
      }
    }
  }
}
