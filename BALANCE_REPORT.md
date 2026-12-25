# Wintermall: Blackest Friday — NVIDIA Skill2Env Monte Carlo Balance Report

- **Tool:** `scripts/balance_audit.mjs` (Deterministic Mulberry32 PRNG, Seed `424242`, **1,000 runs** per player archetype)
- **Matrix Tested:** **20 Combo Weapons × 13 Zombie/Boss Archetypes**
- **Shop-Staff 1:1 Matching Violations:** **0** (every mall wing spawns strictly its matching staff)

## Tuning Applied (Before → After)
1. **Dominant-Strategy Fix (`plasma_katana`):** Cooldown tuned `0.28s → 0.32s`, bringing effective DPS from `202.7` down into the tight balanced band (`149.6–181` DPS, median `160.2`, **0 outliers**).
2. **Heavy/Elemental Parity (`frost_halberd`, `rebar_maul`, `sledge_grenade`):** Lifted low-end slow weapons (`138.6–148.1` → `154–162` DPS) so all 20 combo weapons are genuinely viable alongside the hero **Flammenschwert** (`178.2` DPS).
3. **Casual Survivability Spike Fix:** Tuned Maniac Bosses (`-20%` single-hit spike), Brute (`-18%`), and Normal (`-12%`) damage so Casual players experience a fair, tense challenge instead of unfair instant-kills, while Average and Hardcore remain fast and lethal.

## Key Balance Metrics (Post-Tune)
- **Effective DPS Spread:** `149.6 – 181` (Median: `160.2`, Outliers >±25%: **0**)
- **Normal Zombie TTK Range:** `0.47s – 0.57s`
- **Maniac Boss TTK Range:** `4.31s – 5.21s`

## 1,000-Run Raid Survivability (8 Regular/Staff + 1 Elite + 1 Maniac Boss)
| Player Archetype | Survival Rate | HP P05 | HP P50 | HP P95 | Median Clear Time |
|---|---:|---:|---:|---:|---:|
| **Casual** | 62.7% | 0 | 16 | 69 | 33.0s |
| **Average** | 100.0% | 40 | 62 | 82 | 21.0s |
| **Hardcore** | 100.0% | 56 | 82 | 100 | 14.7s |

## 20 Combo Weapons TTK & Durability Matrix
| Weapon ID | Eff. DPS | Normal TTK | Boss TTK | Durability | Est. Kills/Weapon |
|---|---:|---:|---:|---:|---:|
| `flammenschwert` | 178.2 | 0.48s | 4.38s | 140 | 104 |
| `frost_halberd` | 153.7 | 0.55s | 5.07s | 120 | 92 |
| `tesla_axe` | 149.6 | 0.57s | 5.21s | 115 | 92 |
| `candy_chainsaw` | 165 | 0.52s | 4.73s | 100 | 87 |
| `sledge_grenade` | 161.4 | 0.53s | 4.83s | 90 | 92 |
| `plasma_katana` | 179.1 | 0.47s | 4.35s | 110 | 78 |
| `frost_gloves` | 177.3 | 0.48s | 4.4s | 130 | 77 |
| `shock_bat` | 159.7 | 0.53s | 4.88s | 125 | 78 |
| `holiday_wreath_saw` | 159.4 | 0.53s | 4.89s | 105 | 80 |
| `medieval_greatsword` | 151.7 | 0.56s | 5.14s | 150 | 146 |
| `napalm_mace` | 152.5 | 0.56s | 5.12s | 110 | 99 |
| `blizzard_staff` | 154 | 0.55s | 5.06s | 120 | 88 |
| `volt_spear` | 170.1 | 0.5s | 4.58s | 115 | 83 |
| `firework_club` | 160.2 | 0.53s | 4.87s | 85 | 76 |
| `butcher_cleaver` | 176.6 | 0.48s | 4.42s | 130 | 84 |
| `riot_baton_shock` | 181 | 0.47s | 4.31s | 145 | 88 |
| `ornament_flail` | 155.1 | 0.55s | 5.03s | 95 | 77 |
| `rebar_maul` | 153.9 | 0.55s | 5.07s | 140 | 156 |
| `thermite_scythe` | 180.1 | 0.47s | 4.33s | 105 | 91 |
| `cryo_hammer` | 149.8 | 0.57s | 5.21s | 120 | 116 |
