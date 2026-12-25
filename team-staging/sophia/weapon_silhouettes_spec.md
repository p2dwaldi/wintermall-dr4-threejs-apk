# Wave-5 Waffen-Blueprint – DR4 «Wintermall: Blackest Friday»

**Autorin:** 15.Sophia (Recherche & Skill-Kuratorin) · **Auftrag:** 00.Ana (`ask-dhah7u`) · **Stand:** 25.12.2026
**Status:** Spezifikation, nur lesend erstellt. `src/` und `public/` wurden nicht verändert. Alle Masse in Metern.

**Gelesene Quellen (Ist-Stand):**
- `/workspace/wintermall-dr4/src/weapons/comboWeapons.ts` (493 Zeilen, 20 `WeaponDef`)
- `/workspace/wintermall-dr4/STYLE.md` (27 Zeilen)
- `/workspace/wintermall-dr4/src/entities/hankPlayer.ts` (Weapon-Socket, Zeilen 172–173, 249–254, 274–290)
- `/workspace/wintermall-dr4/public/models/flammenschwert.glb` (binär inspiziert, 400'276 Bytes)
- `/workspace/wintermall-dr4/src/types.ts` (`WeaponDef`, `ElementType`)

---

## 0. Befunde aus dem Ist-Stand (wichtig vor dem Bauen)

1. **Nur `flammenschwert` hat ein GLB.** In `buildWeaponMesh()` gibt es genau eine Sonderbehandlung: `if (weapon.id === "flammenschwert")` lädt `./models/flammenschwert.glb` per `GLTFLoader`, klont `gltf.scene` und hängt den volumetrischen Feuer-Emitter an (`attachFireEmitter(0.22, 1.18, true)`). Bis das GLB geladen ist, zeigt ein Fallback-Quader (0.085 × 1.2 × 0.025, `y = 0.7`).
2. **Die anderen 19 Waffen teilen sich 2 prozedurale Baukasten-Meshes** (bestätigt):
   - **Baukasten H (Kopf):** `category === "heavy" || category === "explosive"` → Griff + Parierstange + Schaft + Kopf-Box (0.26 × 0.22 × 0.36) + Akzent-Zylinder quer (r 0.09, Länge 0.39). Betrifft 7 Waffen: `sledge_grenade`, `medieval_greatsword`, `napalm_mace`, `firework_club`, `ornament_flail`, `rebar_maul`, `cryo_hammer`.
   - **Baukasten K (Klinge):** alle übrigen Kategorien → Griff + Parierstange + Klingen-Box (0.095 breit, 0.026 dick) + Akzent-Schneide. Betrifft 12 Waffen: `frost_halberd`, `tesla_axe`, `candy_chainsaw`, `plasma_katana`, `frost_gloves`, `shock_bat`, `holiday_wreath_saw`, `blizzard_staff`, `volt_spear`, `butcher_cleaver`, `riot_baton_shock`, `thermite_scythe`.
   - Griff: `handleLen = min(0.45, length × 0.34)`, Zylinder r 0.032–0.036, 8 Segmente, Holz `0x5c3c24`. Parierstange 0.22 × 0.045 × 0.07 auf `y = handleLen × 0.85`.
   - Materialien: `bladeMat` = `weapon.color`, Metall 0.86 / Rauheit 0.32; `accentMat` = `weapon.accentColor`, emissiv mit Intensität 2.4 nur wenn `element !== "none"`. Feuer-Emitter zusätzlich bei `element === "fire" || "explosive"`.
   - Folge: Hellebarde, Axt, Kettensäge, Katana, Lanze, Sense, Stab und Fäuste sehen heute alle wie dasselbe gerade Schwert aus; Hammer, Morgenstern, Flegel, Keule und Beton-Brecher wie derselbe Kasten-Kopf.
3. **`flammenschwert.glb` selbst liegt über dem neuen Budget:** 1'720 Tris und 5 Primitives/Materialien (siehe A.2). Für Wave 5 gilt `<= 1'200` Tris und `<= 4` Primitives; das bestehende Hero-GLB bleibt unverändert, ist aber kein Vorbild für die Budgets.
4. **Farbkonflikt (transparent):** `STYLE.md` sperrt genau 5 Farben. Die `color`/`accentColor`-Werte in `comboWeapons.ts` (z. B. `0xd9481e`, `0x70d6ff`, `0x4deeea`, `0xffe66d`) stehen **nicht** in dieser Palette. Dieser Bauplan hält sich an die harte Vorgabe **100 % STYLE.md-Palette** für die neuen GLBs und listet die Code-Farben daneben nur als Referenz. Ob die Code-Farben später an die Palette angepasst werden, entscheidet Ana; dieser Auftrag ändert keinen Code.
5. **Textur-Pflicht aus STYLE.md:** Jedes PBR-Material braucht `>= 512px` `occlusionTexture` (AO), `normalMap` und `roughnessMap`. Das Flammenschwert erfüllt das mit 512×512-JPEGs, AO und Rauheit in einer gepackten Textur (`*_ao-*_rgh`). Keine `transmission` (Glas-Regel).
6. **uv2:** Der Loader ruft `ensureUV2()` auf, das `uv` nach `uv2` kopiert, falls `uv2` fehlt. Das Flammenschwert hat nur `TEXCOORD_0`. Neue GLBs brauchen daher nur **eine** UV-Map.

---

## A. Technische Basis-Konventionen (Mobile-Ready & 360px)

### A.1 Achsen, Grip-Origin, Hierarchie (gemessen am `flammenschwert.glb`)

| Merkmal | Ist-Wert Flammenschwert | Vorgabe für alle neuen Waffen |
|---|---|---|
| Generator | Khronos glTF Blender I/O v5.3.43, glTF 2.0 | Blender-glTF-Export, `+Y Up` |
| Szenen-Hierarchie | `Flammenschwert_Root` (Empty) → `Flammenschwert` (Mesh) | `<Name>_Root` (Empty) → `<Name>` (Mesh), optional Empty-Anker als Kinder des Root |
| Transforms | alle Identität (keine Translation/Rotation/Skalierung) | Identität; alle Transformationen **anwenden** (Apply Location/Rotation/Scale) |
| Längsachse | Blender **+Z** = Spitze, nach Export glTF/Three.js **+Y** | gleich |
| Breitenachse (Klingenbreite, Axtblatt) | Blender X = glTF X | gleich |
| Dickenachse | Blender Y; Aufbauten (Propangas-Tank) auf Blender **+Y** = glTF **−Z** | Aufbauten/asymmetrische Teile auf Blender +Y legen |
| Grip-Origin | Ursprung liegt in der **Griffmitte**: Griff-Leder von Blender Z −0.157 bis +0.086, Radius ≈ 0.022–0.025 | Ursprung = Mitte der Haupthand am Griff |
| Knauf | reicht bis Blender Z −0.238 (unter die Hand) | Knauf/Griffende darf unter Y = 0 liegen, typ. −0.10 bis −0.25 |
| Spitze | Blender Z +1.330 | Spitze ≈ `length` − 0.10 bis −0.12 (siehe Tabelle B) |
| Gesamt-Bounding-Box | X −0.217…+0.217, Y −0.027…+0.098, Z −0.238…+1.330 | pro Waffe in C/D angegeben |
| Skalierung | 1 Einheit = 1 m, Loader skaliert nicht | keine Laufzeit-Skalierung einplanen |
| Attribute | `POSITION`, `NORMAL`, `TEXCOORD_0` | gleich |

**Einhängung im Spiel:** `hankPlayer.ts` hängt `weaponSocket` an den Knoten `WeaponMount` der rechten Hand (Fallback `ArmR`). Am Mount gilt `weaponSocket.rotation.x = −π × 0.42`; im Fallback-Rig `+π × 0.42` und Position `(0, −0.54, 0.08)`. Die Waffe selbst wird ohne eigene Drehung in den Socket gesetzt. **Neue Waffen dürfen deshalb keine Korrektur-Rotation im GLB haben**, sonst liegen sie schief in Hanks Hand.

**Benennung:** Datei = Waffen-ID + `.glb`, klein geschrieben, wie `flammenschwert.glb`: `candy_chainsaw.glb`, `tesla_axe.glb`, `frost_halberd.glb`, `plasma_katana.glb`, `sledge_grenade.glb`, `volt_spear.glb`. Zielordner für die spätere Integration: `public/models/` (wird in diesem Auftrag **nicht** beschrieben). Materialnamen im Stil des Vorbilds: `<Teil><Stoff>Mat`, z. B. `BladeSteelMat`, `GripLeatherMat`.

### A.2 Harte Budgets pro GLB

| Budget | Vorgabe Wave 5 | Ist Flammenschwert |
|---|---|---|
| Dreiecke | **<= 1'200**, Ziel 650–1'150 | 1'720 |
| Primitives = Material-Slots = Draw-Calls | **<= 4** (Ziel 3) | 5 |
| Dateigrösse | Ziel **<= 450 KB**, hart <= 600 KB | 400 KB |
| Texturen | 512×512 JPEG: Albedo, Normal, AO+Rauheit gepackt (R = AO, G = Rauheit), je Material | 15 Bilder, alle 512×512 |
| Materialien | `doubleSided` nur wo nötig (dünne Bleche); Vorbild ist überall `doubleSided: true` | ja |
| Emissive | `emissiveFactor` + `KHR_materials_emissive_strength` (Vorbild: Stärke 2.2) | ja |
| Marken | keine Logos, Schriftzüge, Markenformen | – |
| Farben | nur `#121620`, `#C9A66B`, `#A81C24`, `#FF7A1A`, `#8AC4F2` (Albedo darf diese Farben nur über die Textur abdunkeln/aufhellen, keine neuen Farbtöne) | – |

**Material-Bibliothek (für alle neuen Waffen wiederverwenden, damit Slots teilbar sind):**

| Materialname | Albedo | Metallic | Roughness | Emissive | Einsatz |
|---|---|---|---|---|---|
| `DarkSteelMat` | `#121620` | 0.85 | 0.38 | – | dunkler Stahl, Gehäuse, Klingenrücken |
| `WornSteelMat` | `#121620` aufgehellt über Albedo-Textur (Grauwert-Variation, kein neuer Farbton) | 0.90 | 0.30 | – | Schneiden, blanke Kanten |
| `BrassMat` | `#C9A66B` | 0.88 | 0.32 | – | Messing, Kupferersatz, Beschläge, Gold-Deko |
| `GripLeatherMat` | `#121620` | 0.06 | 0.82 | – | Ledergriff, Gummi |
| `WoodMat` | `#C9A66B` abgedunkelt über Albedo-Textur | 0.05 | 0.78 | – | Holzstiele |
| `CrimsonPaintMat` | `#A81C24` | 0.20 | 0.48 | – | rote Lackierung, Zuckerstange, Raketen |
| `FrostMat` | `#8AC4F2` | 0.10 | 0.18 | `#8AC4F2`, Stärke 1.6 | Eis, Frost, Kryo-Tanks |
| `EmberGlowMat` | `#FF7A1A` | 0.55 | 0.28 | `#FF7A1A`, Stärke 2.2 | Glut, Thermit, Sprengladung |
| `ArcGlowMat` | `#8AC4F2` | 0.55 | 0.25 | `#8AC4F2`, Stärke 2.4 | Lichtbogen, Spulen, Elektroden |
| `StripeLightMat` | `#C9A66B` hell (Textur) | 0.10 | 0.40 | – | helle Zuckerstangen-Streifen (Ersatz für Weiss, das nicht in der Palette ist) |

Hinweis: Elektro und Eis teilen sich den einzigen kühlen Ton `#8AC4F2`. Die Unterscheidung läuft deshalb über die **Silhouette** (Spulen/Gabeln vs. Kristalle/Kufen), nicht über die Farbe.

### A.3 360px-Silhouette-Checkliste

**Massstab:** Spielkamera-Abstand 4.9 m (Zielen 3.1 m), vertikales FOV 62°. Bei 360 px Bildschirmbreite (Hochformat 360×800 angenommen) entspricht 1 px ≈ 0.75 cm in 4.9 m Entfernung.

- [ ] **Schäfte/Stiele:** Durchmesser >= 0.045 (>= 6 px). Dünner als 0.035 ist verboten.
- [ ] **Klingen:** Breite >= 0.070 (>= 9 px), Dicke >= 0.022.
- [ ] **Zähne, Spulen, Kristalle, Stacheln:** Einzelteil >= 0.035 in der kleinsten sichtbaren Ausdehnung (>= 4–5 px); lieber weniger, dafür grössere Zähne.
- [ ] **Ketten/Kabel:** Durchmesser >= 0.030, sonst als dickes Gliederband modellieren.
- [ ] **Kopf-zu-Schaft-Kontrast:** Der Kopf/Wirkteil ist mindestens 2.5× so breit wie der Schaft, damit die Silhouette einen klaren Schwerpunkt hat.
- [ ] **Asymmetrie:** Jede Waffe hat mindestens ein einseitiges Merkmal (Aufbau auf Blender +Y oder seitlicher Kopf), damit sie nicht wie ein Stock wirkt.
- [ ] **Emissive-Akzentzone:** mindestens eine leuchtende Zone >= 0.06 gross am Wirkteil (ausser `element === "none"`: dort Farbkontrast statt Leuchten).
- [ ] **Eindeutigkeit:** Silhouette im 360px-Render als Schwarz-Maske gegen jede der anderen 19 Waffen vergleichen; Verwechslungsgefahr = Nacharbeit.
- [ ] **Rim-Light:** STYLE.md verlangt Fresnel-Rim auf Figuren; dunkle Waffen (`#121620`) brauchen deshalb helle Kanten/Beschläge (`#C9A66B`), damit sie sich vom dunklen Atrium `#121620` abheben.

---

## B. Vollständige 20-Waffen-Übersicht

IDs und Namen stimmen mit dem Auftrag überein; es gibt keine Abweichungen. «Heute» = aktuelles Mesh in `buildWeaponMesh()`.

| # | ID (`comboWeapons.ts`) | Name | Kategorie | Element | length | Code color / accent (Referenz) | Heute | Wave 5 | Datei |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `flammenschwert` | Flammenschwert | elemental | fire | 1.45 | `#d9481e` / `#ffa62b` | eigenes GLB | bleibt (Hero #1) | `flammenschwert.glb` |
| 2 | `frost_halberd` | Kryo-Hellebarde | elemental | ice | 1.65 | `#3b8ec2` / `#99ebff` | Baukasten K | **neues Hero-GLB** | `frost_halberd.glb` |
| 3 | `tesla_axe` | Blitz-Spaltaxt | elemental | electric | 1.35 | `#385796` / `#70d6ff` | Baukasten K | **neues Hero-GLB** | `tesla_axe.glb` |
| 4 | `candy_chainsaw` | Zuckerstangen-Säge | bladed | none | 1.30 | `#d62839` / `#f7f7f7` | Baukasten K | **neues Hero-GLB** | `candy_chainsaw.glb` |
| 5 | `sledge_grenade` | Spreng-Vorschlaghammer | explosive | explosive | 1.38 | `#4a4e57` / `#ff5926` | Baukasten H | **neues Hero-GLB** | `sledge_grenade.glb` |
| 6 | `plasma_katana` | Glüh-Katana | bladed | fire | 1.40 | `#262930` / `#ff6b2b` | Baukasten K | **neues Hero-GLB** | `plasma_katana.glb` |
| 7 | `volt_spear` | Lichtbogen-Lanze | elemental | electric | 1.75 | `#3f4c6b` / `#55d6ff` | Baukasten K | **neues Hero-GLB** | `volt_spear.glb` |
| 8 | `frost_gloves` | Eisbrecher-Fäuste | elemental | ice | 0.72 | `#4a90b8` / `#baf2ff` | Baukasten K | Variante V1 | `frost_gloves.glb` |
| 9 | `shock_bat` | Hochspannungs-Schläger | improvised | electric | 1.15 | `#8f6239` / `#ffe66d` | Baukasten K | Variante V2 | `shock_bat.glb` |
| 10 | `holiday_wreath_saw` | Kranz-Kreissäge | bladed | none | 1.25 | `#2b6e3e` / `#d9383a` | Baukasten K | Variante V3 | `holiday_wreath_saw.glb` |
| 11 | `medieval_greatsword` | Schwarzer Zweihänder | heavy | none | 1.72 | `#333740` / `#c29b4a` | Baukasten H | Variante V4 | `medieval_greatsword.glb` |
| 12 | `napalm_mace` | Brand-Morgenstern | heavy | fire | 1.30 | `#5c3a28` / `#ff7722` | Baukasten H | Variante V5 | `napalm_mace.glb` |
| 13 | `blizzard_staff` | Wintersturm-Stab | elemental | ice | 1.60 | `#5c7ea3` / `#80e5ff` | Baukasten K | Variante V6 | `blizzard_staff.glb` |
| 14 | `firework_club` | Silvester-Raketenkeule | explosive | explosive | 1.22 | `#c22b38` / `#ffd166` | Baukasten H | Variante V7 | `firework_club.glb` |
| 15 | `butcher_cleaver` | Food-Court-Beil | bladed | none | 0.95 | `#9aa4b0` / `#703425` | Baukasten K | Variante V8 | `butcher_cleaver.glb` |
| 16 | `riot_baton_shock` | Security-Schockstock | improvised | electric | 0.98 | `#22252b` / `#4deeea` | Baukasten K | Variante V9 | `riot_baton_shock.glb` |
| 17 | `ornament_flail` | Christbaumkugel-Flegel | explosive | explosive | 1.32 | `#d4a437` / `#e63946` | Baukasten H | Variante V10 | `ornament_flail.glb` |
| 18 | `rebar_maul` | Beton-Brecher | heavy | none | 1.48 | `#6e7378` / `#994a2b` | Baukasten H | Variante V11 | `rebar_maul.glb` |
| 19 | `thermite_scythe` | Thermit-Sense | elemental | fire | 1.68 | `#3b3533` / `#ff5400` | Baukasten K | Variante V12 | `thermite_scythe.glb` |
| 20 | `cryo_hammer` | Gletscher-Hammer | heavy | ice | 1.42 | `#4f6d8a` / `#7ae7ff` | Baukasten H | Variante V13 | `cryo_hammer.glb` |

Summe: 1 bestehend + 6 neue Hero-GLBs + 13 Varianten = **20**.

**Empfehlung zu den Varianten:** Statt die 13 weiter aus Grundkörpern zur Laufzeit zu bauen, bekommt jede ein eigenes kleines GLB aus einem von 4 modularen Basis-Meshes (gleicher Origin, gleiche Achsen). Das hält Draw-Calls bei 3–4 und macht jede Silhouette eigenständig. Die Basis-Meshes sind Bau-Vorlagen in Blender, keine Laufzeit-Dateien:
- **Basis S (Stiel):** Schaft + Griff, für Stab-, Keulen-, Hammer-Varianten.
- **Basis K (Klinge):** Griff + Parierstange + gerade Klinge, für Schwert/Beil.
- **Basis M (Motor):** kurzes Gehäuse mit Griff, für Sägen.
- **Basis F (Faust):** Handschuh-Körper, nur für `frost_gloves`.

---

## C. Detail-Baupläne der 6 neuen Hero-GLBs

Gemeinsam für alle: Blender +Z = Spitze, Origin = Griffmitte, Export `+Y Up`, Root-Empty + ein Mesh, 1 UV-Map, Materialien aus A.2, Texturen 512×512 mit AO/Normal/Rauheit. Anker sind Empties als Kinder des Root; sie kosten keine Primitives.

### C.1 `candy_chainsaw` – Zuckerstangen-Säge

- **Daten:** bladed, element `none`, length 1.30, «Doppel-Kettensäge im Weihnachts-Look».
- **Gesamtlänge/Proportionen:** Z −0.20 (hinterer Griffbügel) bis Z +1.22 (Hakenspitzen) = 1.42 gesamt. Motorblock 0.26 breit (X) × 0.18 tief (Y), Z −0.06…+0.26. Zwei Schwerter parallel, Abstand 0.11, je 0.075 breit, 0.024 dick, Z +0.22…+1.10; Spitzen biegen sich ab Z +1.02 nach aussen und hinten wie Zuckerstangen-Haken (Biegeradius 0.09).
- **Baugruppen & Tris:**

| Baugruppe | Geometrie | Tris |
|---|---|---|
| Motorblock + hinterer Bügelgriff | abgeschrägter Kasten (Bevel 1 Segment), Bügel als 6-seitiger Bogen | 230 |
| Hauptgriff + vorderer Haltegriff | Zylinder 8 Segmente, Griffband als 3 Wülste | 120 |
| 2 Schwerter (Führungsschienen) | flache Profile mit Fase, oben Haken | 220 |
| Sägekette mit Zähnen | 2× 9 Zähne, Zahn 0.04 hoch, 0.045 breit, als Zackenband | 300 |
| Zuckerstangen-Streifen | 2× 4 erhabene Spiralbänder (0.035 breit) um Motorblock und Schwerter | 140 |
| Anlassergriff + Tankdeckel | kleiner Zylinder + Lasche | 50 |
| **Summe** | | **1'060** |

- **Slots (3):**
  1. `CrimsonPaintMat` `#A81C24`, Metallic 0.20, Roughness 0.48 – Motorblock, Schwerter.
  2. `StripeLightMat` `#C9A66B` hell, Metallic 0.10, Roughness 0.40 – Spiralstreifen, Bügel. (Ersatz für das Code-Weiss `#f7f7f7`, das nicht in der Palette ist.)
  3. `DarkSteelMat` `#121620`, Metallic 0.85, Roughness 0.38 – Kette, Zähne, Griffe.
  Kein Emissive (element `none`).
- **360px-Signatur:** zwei parallele Schienen mit nach aussen gebogenen Haken-Spitzen und klobigem Motorblock unten; Zackenrand aussen. Keine andere Waffe hat Doppel-Schienen oder Haken.
- **Anker:** `Anchor_Grip` (0, 0, 0); `Anchor_Tip` (0, 0, 1.22); `Anchor_Chain_L` / `Anchor_Chain_R` (∓0.055, 0, 0.65) für Funken/Späne beim Treffer.
- **Markenfreiheit:** keine Motorsägen-Marke, kein Schriftzug auf dem Gehäuse, generische Form.

### C.2 `tesla_axe` – Blitz-Spaltaxt

- **Daten:** elemental, electric, length 1.35, «Autobatterie + Feuerwehraxt für Kettenblitze».
- **Proportionen:** Z −0.16 (Stielende) bis Z +1.26 (Axtkopf-Oberkante) = 1.42. Stiel Ø 0.048. Axtkopf Z +1.02…+1.26: Spaltblatt nach +X bis X +0.27, Schlagfläche/Dorn nach −X bis X −0.15. Autobatterie als Kasten 0.20 × 0.14 × 0.16 auf Blender +Y (Rückseite), Z +0.30…+0.46, mit 2 Polen oben.
- **Baugruppen & Tris:**

| Baugruppe | Geometrie | Tris |
|---|---|---|
| Stiel + Griffband + Stielende | Zylinder 8 Segmente, Griffband-Wülste | 130 |
| Axtkopf: Spaltblatt mit Fase + Dorn | Profil extrudiert, Schneide angefast | 260 |
| Autobatterie + 2 Pole + Tragegriff | Kasten mit Fase, Pole als 6-Eck-Zylinder | 190 |
| Kupferspule um Stiel (Z +0.55…+0.85) | 5 Windungen als 6-seitiger Torus-Bogen, Draht Ø 0.035 | 220 |
| 2 Kabel Batterie → Spule | Schlauch Ø 0.030 entlang Stiel | 80 |
| 2 Elektroden-Hörner am Kopf | kurze gebogene Stifte, Spitze Ø 0.035 | 90 |
| **Summe** | | **970** |

- **Slots (4):**
  1. `WoodMat` `#C9A66B` abgedunkelt, Metallic 0.05, Roughness 0.78 – Stiel.
  2. `WornSteelMat` `#121620` aufgehellt, Metallic 0.90, Roughness 0.30 – Axtkopf.
  3. `DarkSteelMat`/`CrimsonPaintMat`: Batteriegehäuse `#A81C24`, Metallic 0.20, Roughness 0.50 – Batterie, Kabel.
  4. `ArcGlowMat` `#8AC4F2`, Metallic 0.55, Roughness 0.25, Emissive `#8AC4F2` Stärke 2.4 – Spule, Pole, Elektroden-Hörner.
- **360px-Signatur:** einseitiges, breites Spaltblatt oben, Kasten (Batterie) seitlich am unteren Stieldrittel, leuchtende Spulenringe in der Mitte. Die Batterie macht sie asymmetrisch und klar anders als eine normale Axt.
- **Anker:** `Anchor_Grip` (0,0,0); `Anchor_Tip` (0.27, 0, 1.14) = Schneide; `Anchor_Arc_A` (0, 0, 0.85) und `Anchor_Arc_B` (0, 0, 1.20) als Endpunkte für Kettenblitz-Bögen.
- **Markenfreiheit:** Batterie ohne Etikett/Hersteller, Axt ohne Markenprägung.

### C.3 `frost_halberd` – Kryo-Hellebarde

- **Daten:** elemental, ice, length 1.65, «Flüssigstickstoff-Klinge friert Zombies knallhart ein».
- **Proportionen:** Z −0.22 (Schaftende mit Metallschuh) bis Z +1.55 (Speerspitze) = 1.77. Schaft Ø 0.048. Kopf Z +1.18…+1.55: Speerspitze oben (Länge 0.22, Breite 0.07), Beilblatt nach +X bis X +0.26 (Höhe 0.26), Rabenschnabel-Haken nach −X bis X −0.17. Kryo-Kanister (Zylinder Ø 0.11, Länge 0.30) auf Blender +Y, Z +0.70…+1.00, Schlauch zum Kopf.
- **Baugruppen & Tris:**

| Baugruppe | Geometrie | Tris |
|---|---|---|
| Schaft + Griffband + Schaftschuh | Zylinder 8 Segmente | 140 |
| Speerspitze | 4-seitige Raute, gefast | 60 |
| Beilblatt mit Fase | Profil extrudiert | 200 |
| Rabenschnabel-Haken | gebogenes Profil | 110 |
| Kopftülle + 2 Schaftfedern (Metallbänder am Schaft) | Zylinder + flache Bänder | 110 |
| Kryo-Kanister + Ventil + Schlauch | Zylinder 10 Segmente, Schlauch Ø 0.030 | 190 |
| 6 Eiskristalle an Blatt und Spitze | 6-seitige Doppelpyramiden, Länge 0.07–0.11, Dicke >= 0.035 | 230 |
| **Summe** | | **1'040** |

- **Slots (4):**
  1. `WoodMat` `#C9A66B` abgedunkelt, Metallic 0.05, Roughness 0.78 – Schaft.
  2. `WornSteelMat` `#121620` aufgehellt, Metallic 0.90, Roughness 0.30 – Kopf, Tülle, Schuh.
  3. `DarkSteelMat` `#121620`, Metallic 0.80, Roughness 0.40 – Kanister, Ventil, Schlauch.
  4. `FrostMat` `#8AC4F2`, Metallic 0.10, Roughness 0.18, Emissive `#8AC4F2` Stärke 1.6 – Kristalle, Kanister-Sichtfenster.
- **360px-Signatur:** Drei-Zack-Kopf (Spitze oben, Beil links, Haken rechts) auf langem Schaft plus Kanister-Beule am oberen Schaftdrittel; Kristallzacken am Blatt. Einzige Waffe mit Beil + Spitze + Haken.
- **Anker:** `Anchor_Grip` (0,0,0); `Anchor_Tip` (0, 0, 1.55); `Anchor_Frost` (0.12, 0, 1.32) für Frostnebel am Blatt; `Anchor_Vent` (0, 0.06, 1.00) für Kanister-Dampf.
- **Markenfreiheit:** Kanister ohne Beschriftung, keine Herstellerzeichen.

### C.4 `plasma_katana` – Glüh-Katana

- **Daten:** bladed, fire, length 1.40, «Rasend schnelle erhitzte Stahlklinge».
- **Proportionen:** Z −0.24 (Knauf) bis Z +1.30 (Spitze) = 1.54. Griff Z −0.22…+0.04, Ø 0.046, leicht oval. Runde Stichblatt-Scheibe (Tsuba) Ø 0.13, Dicke 0.018 bei Z +0.05. Klinge gebogen: Krümmung in X, Spitze bei X +0.10, Klingenbreite 0.072 am Ansatz, 0.055 vor der Spitze, Dicke 0.022, einseitig geschliffen. Glühende Schneide als eigener Streifen 0.026 breit auf der Schneiden-Seite (+X).
- **Baugruppen & Tris:**

| Baugruppe | Geometrie | Tris |
|---|---|---|
| Klinge gebogen (8 Segmente entlang der Krümmung) | Profil mit Rücken und Fase | 300 |
| Glüh-Schneide | Streifen entlang der Schneide | 140 |
| Griff + Rauten-Wicklung (5 Rauten sichtbar, je >= 0.035) | ovaler Zylinder + Wickelbänder | 190 |
| Tsuba (rund, 12 Segmente) | Scheibe | 80 |
| Knaufkappe + Griffabschluss | kleine Kappen | 60 |
| Heizspirale am Klingenansatz (Z +0.08…+0.22) | 3 Windungen | 110 |
| **Summe** | | **880** |

- **Slots (3):**
  1. `DarkSteelMat` `#121620`, Metallic 0.88, Roughness 0.30 – Klinge, Tsuba, Knauf.
  2. `GripLeatherMat` `#121620` mit `#A81C24`-Wicklung in der Albedo-Textur, Metallic 0.06, Roughness 0.82 – Griff.
  3. `EmberGlowMat` `#FF7A1A`, Metallic 0.55, Roughness 0.28, Emissive `#FF7A1A` Stärke 2.2 – Schneide, Heizspirale.
- **360px-Signatur:** schlanke, sichtbar gebogene Klinge mit glühender Schneide und runder Stichblatt-Scheibe; kein Tank, keine Parierstangen-Enden. Abgrenzung zum Flammenschwert: gebogen statt gerade, rund statt quer, kein Propangas-Tank.
- **Anker:** `Anchor_Grip` (0,0,0); `Anchor_Tip` (0.10, 0, 1.30); `Anchor_Fire` (0.02, 0, 0.10) Startpunkt für den bestehenden Feuer-Emitter entlang der Klinge (Höhe ≈ 1.15).
- **Markenfreiheit:** keine Schriftzeichen auf Klinge oder Tsuba, keine Herstellerzeichen.

### C.5 `sledge_grenade` – Spreng-Vorschlaghammer

- **Daten:** explosive, explosive, length 1.38, «Schwerer Hammer mit Knallkapsel-Aufschlag».
- **Proportionen:** Z −0.18 bis Z +1.30 (Kopf-Oberkante) = 1.48. Stiel Ø 0.050. Hammerkopf quer (X) 0.40 lang, 0.17 hoch (Z), 0.15 tief (Y), Z +1.08…+1.25; Schlagflächen an beiden Enden leicht gewölbt. Sprengladung: Zylinder Ø 0.12, Länge 0.20, oben auf dem Kopf (Z +1.25…+1.30 reicht in die Silhouette als Aufsatz bis Z +1.42), mit Zündkapsel und kurzer Zündschnur; zwei Spannbänder.
- **Baugruppen & Tris:**

| Baugruppe | Geometrie | Tris |
|---|---|---|
| Stiel + Griffwicklung + Stielende | Zylinder 8 Segmente | 130 |
| Hammerkopf mit Fasen und gewölbten Schlagflächen | Kasten, Bevel 1 Segment | 240 |
| Kopfkeil/Stielaufnahme | Keil + Ring | 60 |
| Sprengladung + Zündkapsel | Zylinder 10 Segmente + Kapsel | 170 |
| 2 Spannbänder + 4 Nieten | Bänder, Nieten Ø 0.035 | 120 |
| Zündschnur + Warnring | Schlauch Ø 0.030, Ring | 70 |
| Splitter-Stollen auf den Schlagflächen | 2× 4 Stollen, 0.035 hoch | 110 |
| **Summe** | | **900** |

- **Slots (4):**
  1. `WoodMat` `#C9A66B` abgedunkelt, Metallic 0.05, Roughness 0.78 – Stiel.
  2. `DarkSteelMat` `#121620`, Metallic 0.85, Roughness 0.40 – Hammerkopf, Stollen.
  3. `CrimsonPaintMat` `#A81C24`, Metallic 0.20, Roughness 0.50 – Sprengladung, Spannbänder.
  4. `EmberGlowMat` `#FF7A1A`, Metallic 0.55, Roughness 0.28, Emissive `#FF7A1A` Stärke 2.2 – Zündkapsel, Warnring.
- **360px-Signatur:** grosser Querblock oben (T-Form) mit aufgesetztem Zylinder und Zündschnur. Abgrenzung zu `cryo_hammer` (Kristall-Zacken, keine Ladung) und `rebar_maul` (Betonwürfel, rostige Streben).
- **Anker:** `Anchor_Grip` (0,0,0); `Anchor_Tip` (0.20, 0, 1.16) = Schlagfläche +X; `Anchor_Blast` (0, 0, 1.36) = Explosionszentrum an der Ladung.
- **Markenfreiheit:** Ladung ohne Beschriftung, generische Zylinderform.

### C.6 `volt_spear` – Lichtbogen-Lanze

- **Daten:** elemental, electric, length 1.75, «Lange Stosslanze mit Überspannungs-Spitze».
- **Proportionen:** Z −0.25 (Lanzenfuss mit Metallschuh) bis Z +1.64 (Gabelspitzen) = 1.89. Schaft Ø 0.046. Spitze als **Gabel mit 2 Zinken**, Z +1.36…+1.64, Zinkenabstand 0.09, Zinken Ø 0.036. Überspannungs-Spule Z +1.10…+1.34, Aussendurchmesser 0.13. Zwei Isolator-Ringe aus Messing. Parier-/Handschutz-Scheibe Ø 0.16 bei Z +0.20.
- **Baugruppen & Tris:**

| Baugruppe | Geometrie | Tris |
|---|---|---|
| Schaft + Fuss-Schuh + Griffband | Zylinder 8 Segmente | 150 |
| Handschutz-Scheibe | Scheibe 12 Segmente | 70 |
| Gabelkopf mit 2 Zinken + Mittelsteg | Profile, Zinken 6-seitig | 230 |
| Überspannungs-Spule (6 Windungen) | 6-seitiger Draht Ø 0.035 | 260 |
| 2 Isolator-Ringe | Ringe | 80 |
| Kondensator-Dose am unteren Schaft (Blender +Y) | Zylinder Ø 0.09, Länge 0.16 | 120 |
| Kabel Dose → Spule | Schlauch Ø 0.030 | 60 |
| **Summe** | | **970** |

- **Slots (4):**
  1. `DarkSteelMat` `#121620`, Metallic 0.85, Roughness 0.38 – Schaft, Dose, Fuss.
  2. `BrassMat` `#C9A66B`, Metallic 0.88, Roughness 0.32 – Isolator-Ringe, Handschutz.
  3. `WornSteelMat` `#121620` aufgehellt, Metallic 0.90, Roughness 0.30 – Gabelzinken.
  4. `ArcGlowMat` `#8AC4F2`, Metallic 0.55, Roughness 0.25, Emissive `#8AC4F2` Stärke 2.4 – Spule, Zinkenspitzen.
- **360px-Signatur:** längste Waffe, gerader Schaft, oben eine zweizinkige Gabel mit leuchtendem Spulenwulst darunter. Einzige Waffe mit Gabelspitze.
- **Anker:** `Anchor_Grip` (0,0,0); `Anchor_Tip` (0, 0, 1.64); `Anchor_Arc_A` (−0.045, 0, 1.64) und `Anchor_Arc_B` (+0.045, 0, 1.64) = Lichtbogen zwischen den Zinken.
- **Markenfreiheit:** keine Beschriftung auf Dose oder Schaft.

**Tri-Spanne der 6 Hero-GLBs:** 880 (`plasma_katana`) bis 1'060 (`candy_chainsaw`); alle im Zielbereich 650–1'150 und <= 1'200. Slots: 3 oder 4.

---

## D. Visuelle Varianten der übrigen 13 Kombiwaffen

Alle Varianten: gleicher Origin/Achsen wie A.1, <= 1'200 Tris gesamt (Basis + Aufsatz), <= 4 Slots, Palette aus A.2, 360px-Regeln aus A.3.

### V1 `frost_gloves` – Eisbrecher-Fäuste
- **Basis:** F (Faust). Ein grosser Boxhandschuh um die rechte Hand, Z −0.08…+0.56, Breite 0.20, Tiefe 0.17; Stulpe bis Z −0.14.
- **Unterscheidungsmerkmal:** 3 Knöchel-Eiskristalle (Länge 0.09, Dicke >= 0.04) auf der Vorderseite (+X) und ein Frost-Reif um die Stulpe.
- **Tris:** Handschuh 420 + Stulpe 120 + 3 Kristalle 210 + Reif 60 = **810**.
- **Material:** Handschuh `CrimsonPaintMat` `#A81C24` (Metallic 0.10, Roughness 0.55); Stulpe `GripLeatherMat` `#121620`; Kristalle/Reif `FrostMat` `#8AC4F2`, Emissive Stärke 1.6.
- **360px:** einzige kurze, runde Faust-Silhouette ohne Stiel; Eiszacken an der Faust.

### V2 `shock_bat` – Hochspannungs-Schläger
- **Basis:** S (Stiel), als Baseballschläger: Griff Ø 0.046, Keule wird zu Z +0.95 hin Ø 0.11 dick, Ende Z +1.05.
- **Unterscheidungsmerkmal:** Kupferwicklung (`BrassMat`) in 4 breiten Bändern (0.04) um die Keule und eine Schockspule (Ø 0.15) am Keulenkopf.
- **Tris:** Schläger 260 + Wicklung 160 + Spule 220 + Griffband 60 = **700**.
- **Material:** Schläger `WoodMat` `#C9A66B` abgedunkelt; Wicklung `BrassMat` `#C9A66B`; Spule `ArcGlowMat` `#8AC4F2`, Emissive Stärke 2.4.
- **360px:** keulenförmig, unten dünn, oben dick und rund; leuchtender Ring am Kopf. Anders als Tonfa (L-Form) und Lanze (Gabel).

### V3 `holiday_wreath_saw` – Kranz-Kreissäge
- **Basis:** M (Motor), Gehäuse Z −0.10…+0.30, Griff quer.
- **Unterscheidungsmerkmal:** Sägeblatt als Scheibe Ø 0.46 in der X-Z-Ebene, Mitte bei Z +0.72, mit 12 groben Zähnen (0.045); darum ein Kranz-Ring (Torus, Schlauch Ø 0.07) aus Tannengrün-Ersatz.
- **Tris:** Motor/Griff 300 + Sägeblatt mit Zähnen 360 + Kranz 260 + Schleife/Band 80 = **1'000**.
- **Material:** Gehäuse `DarkSteelMat` `#121620`; Sägeblatt `WornSteelMat`; Kranz `BrassMat` `#C9A66B` abgedunkelt (Grün gibt es in der Palette nicht; Code-Farbe `#2b6e3e` nur Referenz); Schleife `CrimsonPaintMat` `#A81C24`. Kein Emissive (element `none`), dafür roter Schleifen-Kontrast.
- **360px:** einzige Waffe mit grosser runder Scheibe samt Kranz am Ende; sofort als Kreis erkennbar.
- **Hinweis:** Tannengrün fehlt in STYLE.md. Falls Ana Grün zulassen will, wäre das eine Paletten-Entscheidung ausserhalb dieses Auftrags.

### V4 `medieval_greatsword` – Schwarzer Zweihänder
- **Basis:** K (Klinge), lang: Z −0.26…+1.62.
- **Unterscheidungsmerkmal:** sehr lange Parierstange (0.52 breit) mit nach oben gebogenen Enden, langer Griff (0.42) für zwei Hände, breite gerade Klinge (0.13) mit Mittelgrat, Parierhaken.
- **Tris:** Klinge 340 + Parierstange 160 + Griff/Knauf 200 + Parierhaken 80 + Mittelgrat 60 = **840**.
- **Material:** Klinge `DarkSteelMat` `#121620` (Metallic 0.90, Roughness 0.34); Parierstange/Knauf `BrassMat` `#C9A66B`; Griff `GripLeatherMat`. Kein Emissive.
- **360px:** langes Kreuz-Schwert mit breiter, geschwungener Parierstange und Messing-Akzenten; ohne Tank und ohne Glut, dadurch klar anders als Flammenschwert und Katana.

### V5 `napalm_mace` – Brand-Morgenstern
- **Basis:** S (Stiel), Z −0.16…+1.05.
- **Unterscheidungsmerkmal:** Stachelkugel Ø 0.24 bei Z +1.12 mit 8 dicken Stacheln (Länge 0.07, Basis 0.04) und ein Ölbehälter (Zylinder Ø 0.10, Länge 0.18) seitlich auf Blender +Y bei Z +0.55.
- **Tris:** Stiel 150 + Kugel 260 + 8 Stacheln 240 + Ölbehälter 150 + Halterung 60 = **860**.
- **Material:** Stiel `WoodMat`; Kugel/Stacheln `DarkSteelMat`; Behälter `CrimsonPaintMat` `#A81C24`; Stachelspitzen `EmberGlowMat` `#FF7A1A`, Emissive Stärke 2.2. Bestehender Feuer-Emitter bleibt nutzbar.
- **360px:** Kugel mit Stachelkranz oben, Beule am Stiel; einzige Stachelkugel.

### V6 `blizzard_staff` – Wintersturm-Stab
- **Basis:** S (Stiel), Z −0.22…+1.40.
- **Unterscheidungsmerkmal:** oben ein offener Kronenring (Ø 0.26) aus 3 gebogenen Messing-Klauen, darin ein grosser Eiskristall (Länge 0.22, Dicke 0.09) und 3 kleine Kristalle; Zerstäuber-Düse seitlich.
- **Tris:** Stab 170 + Kronenring/Klauen 260 + grosser Kristall 120 + 3 kleine 180 + Düse 90 = **820**.
- **Material:** Stab `WoodMat`; Klauen `BrassMat` `#C9A66B`; Kristalle `FrostMat` `#8AC4F2`, Emissive Stärke 1.6; Düse `DarkSteelMat`.
- **360px:** Stab mit offenem Ring/Krone und Kristall oben; keine Klinge, kein Haken.

### V7 `firework_club` – Silvester-Raketenkeule
- **Basis:** S (Stiel) als Eisenrohr Ø 0.055, Z −0.14…+0.70.
- **Unterscheidungsmerkmal:** Bündel aus 5 Raketenrohren (je Ø 0.06, Länge 0.42) um das obere Rohr, Z +0.62…+1.06, mit Kegelspitzen und sichtbaren Zündschnüren.
- **Tris:** Rohr/Griff 160 + 5 Rohre 350 + 5 Kegel 150 + Zündschnüre 90 + Spannband 60 = **810**.
- **Material:** Rohr `DarkSteelMat`; Raketen `CrimsonPaintMat` `#A81C24` mit `BrassMat`-Streifen `#C9A66B`; Zündschnur-Enden `EmberGlowMat` `#FF7A1A`, Emissive Stärke 2.2.
- **360px:** Bündel paralleler Röhren mit Kegelspitzen oben, wie ein dickes Rohrbündel; einzigartig.

### V8 `butcher_cleaver` – Food-Court-Beil
- **Basis:** K (Klinge), kurz: Z −0.12…+0.86.
- **Unterscheidungsmerkmal:** breites rechteckiges Blatt (0.24 hoch in X, 0.50 lang), Loch in der oberen Blattecke (Ø 0.04), Holzgriff mit 3 Nieten.
- **Tris:** Blatt 220 + Schneidenfase 80 + Griff 150 + Nieten 60 = **510** (unter Zielbereich, aber Silhouette trägt; optional Fase verstärken).
- **Material:** Blatt `WornSteelMat` `#121620` aufgehellt (Metallic 0.90, Roughness 0.28); Griff `WoodMat` `#C9A66B` abgedunkelt; Nieten `BrassMat`. Kein Emissive.
- **360px:** kurzes, sehr breites Rechteck-Blatt; einzige kurze Hackmesser-Form.

### V9 `riot_baton_shock` – Security-Schockstock
- **Basis:** S (Stiel), Stock Ø 0.048, Z −0.10…+0.90.
- **Unterscheidungsmerkmal:** Tonfa-Seitengriff im rechten Winkel (Länge 0.20, Ø 0.046) bei Z +0.12 nach +X, zwei Elektroden-Kontakte an der Spitze.
- **Tris:** Stock 180 + Seitengriff 120 + Griffband 60 + 2 Elektroden 80 + Kontaktring 50 = **490** (Silhouette trägt; optional Riffelung ergänzen).
- **Material:** Stock/Seitengriff `GripLeatherMat`/`DarkSteelMat` `#121620`; Ring `BrassMat` `#C9A66B`; Elektroden `ArcGlowMat` `#8AC4F2`, Emissive Stärke 2.4.
- **360px:** einzige L-förmige Silhouette; kurz und kompakt.

### V10 `ornament_flail` – Christbaumkugel-Flegel
- **Basis:** S (Stiel), Griff Z −0.14…+0.55.
- **Unterscheidungsmerkmal:** 5 dicke Kettenglieder (Glied 0.07 lang, Draht Ø 0.032) von Z +0.55 bis +0.90, daran eine Deko-Kugel Ø 0.26 bei Z +1.04 mit Kappe und Aufhänger; Kugel leicht seitlich versetzt (+X 0.04) für Asymmetrie.
- **Tris:** Griff 150 + 5 Glieder 300 + Kugel 300 + Kappe/Aufhänger 90 + Zierband 60 = **900**.
- **Material:** Griff `GripLeatherMat`; Kette `DarkSteelMat`; Kugel `BrassMat` `#C9A66B` (Metallic 0.90, Roughness 0.22); Zierband/Kappe `CrimsonPaintMat` `#A81C24`; Zierband zusätzlich `EmberGlowMat`-Akzent `#FF7A1A` Stärke 1.8 (explosive).
- **360px:** Kugel an Kette, vom Griff abgesetzt; einzige hängende Kugel-Silhouette.

### V11 `rebar_maul` – Beton-Brecher
- **Basis:** S (Stiel) aus Armierungseisen Ø 0.046 mit Rippen (Rippen 0.012 hoch, als Ringwülste), Z −0.18…+1.10.
- **Unterscheidungsmerkmal:** grober Betonwürfel 0.30 × 0.26 × 0.26 als Kopf, Kanten ausgebrochen, 2 herausstehende, umgebogene Armierungseisen-Enden (Ø 0.04).
- **Tris:** Rippen-Stiel 260 + Betonwürfel mit Bruchkanten 380 + 2 Eisen-Enden 120 + Bindedraht 60 = **820**.
- **Material:** Eisen `DarkSteelMat` `#121620` mit sparsamen Rostflecken aus dunklem `#A81C24` in der Albedo-Textur; Beton `#C9A66B` stark abgedunkelt über Textur, Metallic 0.02, Roughness 0.92. Kein Emissive.
- **360px:** klobiger, unregelmässiger Würfel mit herausstehenden Drahtenden; einzige rohe Baustellen-Silhouette.

### V12 `thermite_scythe` – Thermit-Sense
- **Basis:** S (Stiel), Z −0.22…+1.50, mit einem Quergriff (Länge 0.18) bei Z +0.55 nach −X.
- **Unterscheidungsmerkmal:** gebogenes Sensenblatt, Länge 0.62, vom Schaftende bei Z +1.50 nach +X geschwungen, Blattbreite 0.09, Schneide innen glühend.
- **Tris:** Stiel 170 + Quergriff 80 + Blatt 320 + Glüh-Schneide 140 + Blattaufnahme 70 = **780**.
- **Material:** Stiel `WoodMat`; Blatt `DarkSteelMat`; Aufnahme `BrassMat`; Schneide `EmberGlowMat` `#FF7A1A`, Emissive Stärke 2.2.
- **360px:** langer Stiel mit grossem, seitlich geschwungenem Hakenblatt oben; einzige Sichel-Silhouette.

### V13 `cryo_hammer` – Gletscher-Hammer
- **Basis:** S (Stiel), Z −0.18…+1.18.
- **Unterscheidungsmerkmal:** Hammerkopf als kantiger Eisblock 0.38 × 0.20 × 0.20 mit 4 grossen Eiszacken (Länge 0.08) an Ober- und Unterseite, Metallkern sichtbar in der Mitte, Kühlleitung am Stiel.
- **Tris:** Stiel 150 + Metallkern/Kopf 220 + Eisblock 260 + 4 Zacken 180 + Kühlleitung 80 = **890**.
- **Material:** Stiel `DarkSteelMat`; Kern `WornSteelMat`; Eis `FrostMat` `#8AC4F2`, Emissive Stärke 1.6; Leitung `BrassMat`.
- **360px:** T-Form wie ein Hammer, aber Kopf mit Zackenkranz und hellblauem Leuchten; anders als `sledge_grenade` (Zylinder-Ladung, rot/orange).

**Tri-Spanne der 13 Varianten:** 490 (`riot_baton_shock`) bis 1'000 (`holiday_wreath_saw`), alle <= 1'200.

---

## E. Umsetzung & QA (Blender Headless & Integration)

### E.1 Bau-Reihenfolge (ohne `src/` oder `public/` zu verändern)
1. Arbeitsordner ausserhalb des Repos anlegen, z. B. `/tmp/dr4_wave5_weapons/` (Skripte, `.blend`, GLB-Exporte, Renders).
2. Konvention aus `flammenschwert.glb` übernehmen: Blender +Z = Spitze, Origin Griffmitte, Root-Empty `<Name>_Root`.
3. Zuerst die 6 Hero-GLBs nach Abschnitt C bauen, danach die 13 Varianten nach Abschnitt D aus den Basis-Meshes S/K/M/F.
4. Materialien aus A.2, Texturen 512×512 (Albedo, Normal, AO+Rauheit gepackt), Emissive mit `KHR_materials_emissive_strength`.
5. Export glTF Binary, `+Y Up`, Transformationen angewendet, nur selektierte Objekte, keine Kameras/Lichter.
6. QA nach E.2; Ergebnisse als JSON/PNG in den Arbeitsordner.
7. Übergabe an Ana mit Liste der Dateien, Messwerten und Render. **Einbau in `public/models/` und Loader-Erweiterung in `comboWeapons.ts` erst nach Freigabe durch Ana/Sandro** durch die zuständige Person; diese Spezifikation nimmt das nicht vorweg.

### E.2 Automatische Prüf-Metriken (pro GLB)

| Prüfung | Kriterium | Methode |
|---|---|---|
| Dreiecke | <= 1'200 (Ziel 650–1'150) | Summe `indices/3` über alle Primitives |
| Primitives/Materialien | <= 4 | Anzahl Primitives und `materials` |
| Dateigrösse | <= 600 KB, Ziel <= 450 KB | Dateigrösse |
| Achse | längste Ausdehnung entlang glTF +Y | Bounding-Box |
| Grip-Origin | Griff-Vertices um Ursprung, Radius 0.020–0.030; Knauf Y < 0 | Vertices mit \|Y\| < 0.05 auswerten |
| Transforms | alle Knoten Identität | `translation`/`rotation`/`scale` prüfen |
| Hierarchie | Root-Empty + Mesh | `nodes`/`scenes` |
| Spitze | Y-max ≈ `length` − 0.10 (±0.08) | Bounding-Box |
| Texturen | je Material `occlusionTexture`, `normalTexture`, `metallicRoughnessTexture`; alle >= 512×512 | glTF-JSON + JPEG-Header |
| uv2 | `TEXCOORD_0` vorhanden (Loader kopiert nach uv2) | Attribute |
| Farben | Albedo-/Emissive-Grundfarben nur aus `#121620`, `#C9A66B`, `#A81C24`, `#FF7A1A`, `#8AC4F2` | Textur-Farbton-Histogramm, `emissiveFactor` |
| Emissive | vorhanden, wenn `element !== "none"` | Material-Check |
| Glas | keine `KHR_materials_transmission` | `extensionsUsed` |
| Mindestdicken | Schaft >= 0.045, Klinge >= 0.070 breit, Details >= 0.035 | Querschnitt-Messung |
| 360px-Render | Front, Seite, 3/4 bei 360 px Breite, Kamera 4.9 m, FOV 62; Schwarz-Silhouetten-Vergleich aller 20 | Render + Masken-Vergleich |
| Markenfreiheit | keine Schrift, Logos, Markenformen | Sichtprüfung im Render |
| Referenz | Vergleich mit `flammenschwert.glb` in gleicher Hand-Pose (Socket-Rotation −π × 0.42) | gemeinsamer Render |

### E.3 Abnahme
- Alle 19 neuen GLBs bestehen E.2.
- Jede der 20 Waffen ist in der 360px-Silhouetten-Übersicht eindeutig.
- Keine Änderung in `src/` oder `public/` durch die Blueprint-Erstellung.
