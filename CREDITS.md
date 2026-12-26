# CREDITS — DR4 «Wintermall: Blackest Friday»

## NVIDIA SimReady 3D-Assets (CC-BY-4.0)
- **Quelle:** Hugging-Face-Datensatz `nvidia/simready-assets` — https://huggingface.co/datasets/nvidia/simready-assets
- **Urheber / Attribution:** 3D-Assets von **NVIDIA Corporation**, Datensatz «SimReady Assets» (`nvidia/simready-assets`), lizenziert unter **Creative Commons Attribution 4.0 International (CC-BY-4.0)** — https://creativecommons.org/licenses/by/4.0/
- **Aenderungen (gemäss CC-BY-4.0):** Die Original-OpenUSD-Assets wurden in Blender 5.3.1 nach GLB v2 konvertiert, Instanz-Prototypen aufgeloest, Geometrie per Planar-Dissolve und Decimate auf <= 1'500 Dreiecke reduziert, Materialien zusammengeführt (<= 4 Primitives), Texturen auf 512x512 JPEG skaliert, ORM-Maps (R=AO, G=Roughness, B=Metallic) als `occlusionTexture` verdrahtet (0 `KHR_materials_transmission`) und auf `min_y = 0` zentriert.

### Eingebundene NVIDIA SimReady Props (11/11 CC-BY-4.0)
| Datei | Original-Asset (`nvidia/simready-assets`) | Zone in der Wintermall |
|---|---|---|
| `public/models/props/simready_first_aid_cabinet_wall.glb` | `safety_firstAidCabinet_wallMounted_a01` | Holiday Pharmacy (EG) |
| `public/models/props/simready_toolbox_hardcase.glb` | `storage_toolbox_standard_hardCase_d01` | Winter Hardware (EG) |
| `public/models/props/simready_steel_drum.glb` | `drum_steel_a01` | UG Hochregal-Lager & Anlieferung |
| `public/models/props/simready_pallet_jack_lowprofile.glb` | `palletJack_lowProfile_a01` | UG Hochregal-Lager & Anlieferung |
| `public/models/props/simready_utility_cart.glb` | `equipment_utility_cart_e01` | Atrium / Galerie Service-Rand & UG Hochregal-Lager |
| `public/models/props/simready_fire_extinguisher_abc.glb` | `fireExtinguisher_abc_a03` | Mall-Korridore, Atrium & Schutzraum |
| `public/models/props/simready_toaster.glb` | `appliance_toaster_a01` | Food Court Theke (EG) |
| `public/models/props/simready_warehouse_crate_wood.glb` | `warehouse_crate_b01` | Anlieferung & UG Hochregal-Lager |
| `public/models/props/simready_pos_terminal.glb` | `computer_terminal_pos_c01` | TechZone / Kasse & Shopping Gallery (EG) |
| `public/models/props/simready_retail_shelf.glb` | `storage_shelf_basic_a01` | Atrium & Shopping Gallery Regalnischen (EG) |
| `public/models/props/simready_cordless_drill.glb` | `powerTool_drill_a01` | Winter Hardware Werkbank & Food Court Wartung (EG) |

- **Wave-22 Reduktionshinweis (CC-BY-4.0):** `computer_terminal_pos_c01` (55'914 → 1'442 Tris) und `powerTool_drill_a01` (148'387 → 1'450 Tris, 5 Primitives) per Planar-Dissolve + Collapse-Decimate in Blender 5.3.1 optimiert; bei `storage_shelf_basic_a01` (1'246'022 → 564 Tris, 1 Primitive) wurden die 47 kastenförmigen Regalteile als exakte Begrenzungsquader mit Original-512×512-PBR-Texturen und 100 % `occlusionTexture` rekonstruiert.
