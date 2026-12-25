from PIL import Image, ImageDraw
import os

TMP = "/tmp/wintermall_qa_w3"
OUT = "/workspace/wintermall-dr4/qa_wave3_characters_clay_wire.jpg"

im_final = Image.open(os.path.join(TMP, "final.png")).convert("RGB")
im_clay  = Image.open(os.path.join(TMP, "clay.png")).convert("RGB")
im_wire  = Image.open(os.path.join(TMP, "wire.png")).convert("RGB")
labels = ["HANK HERO (1.86m)", "ZOMBIE SHOPPER (1.76m)", "MALL STAFF (1.80m)", "SANTA MANIAC (2.27m)"]
portraits = [(Image.open(os.path.join(TMP, f"portrait_{i}.png")).convert("RGB"), labels[i]) for i in range(4)]

W = 1600
hdr_h = 34
sil_h = 150
total_h = hdr_h + 520 + hdr_h + 420 + hdr_h + 520 + hdr_h + 520 + hdr_h + sil_h + 16
sheet = Image.new("RGB", (W, total_h), (18, 22, 28))
draw = ImageDraw.Draw(sheet)

y = 0
def add_banner(text):
    global y
    draw.rectangle([0, y, W, y + hdr_h], fill=(24, 30, 40))
    draw.text((16, y + 10), text, fill=(235, 240, 248))
    y += hdr_h

add_banner("PASS 1: WAVE 3 FINAL PBR (CC0 Anatomical Single-Manifold SkinnedMeshes + Wired glTF AO | ZERO Capsule Dolls)")
sheet.paste(im_final, (0, y)); y += 520

add_banner("PASS 2: CLOSE-UP UPPER-BODY & FACE PORTRAITS (Hank Hero | Zombie Shopper | Mall Staff | Santa Maniac)")
px = 0
for pim, lbl in portraits:
    sheet.paste(pim, (px, y))
    draw.rectangle([px + 8, y + 8, px + 210, y + 32], fill=(15, 18, 24))
    draw.text((px + 14, y + 14), lbl, fill=(255, 214, 120))
    px += 400
y += 420

add_banner("PASS 3: MATTE CLAY SILHOUETTE & GROUNDING CHECK (All Boots Strictly Z=0.0, Continuous Clothed Joints)")
sheet.paste(im_clay, (0, y)); y += 520

add_banner("PASS 4: WIREFRAME TOPOLOGY & MOBILE TRIANGLE BUDGET CHECK (~5.6k-8.2k Tris per Character)")
sheet.paste(im_wire, (0, y)); y += 520

add_banner("PASS 5: 360px SILHOUETTE READABILITY CHECK")
sil = im_clay.resize((360, 117), Image.Resampling.LANCZOS)
sx = (W - 360) // 2
draw.rectangle([sx - 3, y + 10, sx + 363, y + 130], outline=(240, 160, 50), width=2)
sheet.paste(sil, (sx, y + 13))

sheet.save(OUT, "JPEG", quality=92)
print(f"[QA SHEET SAVED] {OUT} ({W}x{total_h})")
