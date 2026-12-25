# Wintermall: Blackest Friday — STYLE.md (Wave 2 AAA Art & Feel Contract)

## 1. Locked 5-Color DR4 Christmas Mall Palette
1. **Atrium Night Shadow (Primary Dark):** `#121620` — cold snowy skylight darkness & deep mall corners.
2. **Warm Terrazzo & Festive Gold (Architectural Base):** `#C9A66B` — polished terrazzo tiles, brass railings, warm holiday garlands.
3. **Blackest Friday Crimson (Hero Accent & Gore):** `#A81C24` — Christmas banners, Santa Maniac coat, deep glossy DR4 blood decals.
4. **Flammenschwert Ember Orange (VFX Highlight):** `#FF7A1A` — volumetric propane-blade fire, sparks, warm fairy-light bounce.
5. **Winter Skylight Frost (Cool Rim & Contrast):** `#8AC4F2` — cold moonlit roof glass, Fresnel rim light separating dark silhouettes.

## 2. Lighting & Rendering Contract
- **Tone Mapping:** ACES Filmic (`uExposure: 1.08`) with subtle warm-gold highlights vs. cool winter-blue shadows.
- **IBL:** Procedural HDRI via `PMREMGenerator` (`envMapIntensity: 0.9–1.25`).
- **Relief & Readability:** Steep Parallax Occlusion Mapping (SPOM) height-map relief + micro-contact shadows on terrazzo floors and stone/brick mall walls (0 extra render targets). GameDev-AI Fresnel Rim Lighting on all characters, zombies, and bosses.
- **Shadows & Grounding:** Soft directional shadow map + static/dynamic contact shadow decals strictly under every character, zombie, and prop. All character boots planted at exact `Y = 0`.
- **Glass Rule:** Strictly alpha-blended reflective glass (`transparent: true`, `roughness: 0.12`, `metalness: 0.18`). **ZERO `MeshPhysicalMaterial.transmission` anywhere.**

## 3. Typography (1 Family)
- **Single Family:** System geometric sans-serif stack (`Inter, "Segoe UI", system-ui, -apple-system, sans-serif`) with tabular numerals (`font-variant-numeric: tabular-nums`) for HP, PP, Combo, and Durability counters.
- **UI Scaling:** Live controller-adjustable `100% / 125% / 150%`, strictly brand-free controller labels.

## 4. Explicit Anti-List (NEVER ALLOWED)
- NO purple/magenta AI gradients or cyberpunk neon slop.
- NO Roblox/Minecraft blocky look or plastic/clay untextured surfaces (every PBR material MUST have `>= 512px` wired `aoMap` / `occlusionTexture`, `normalMap`, and `roughnessMap`).
- NO floating feet, detached limbs, or mirrored banner text.
- NO Three.js `MeshPhysicalMaterial.transmission` (breaks 60 FPS on Galaxy S23 Ultra).
- NO touch buttons, virtual joysticks, on-screen keyboards, or `navigator.vibrate`.
- NO per-frame heap allocations (`new THREE.Vector3/Matrix4`) inside `requestAnimationFrame` hot loops.
