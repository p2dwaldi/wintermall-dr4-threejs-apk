from PIL import Image, ImageDraw
import os

TMP = "/tmp/wintermall_qa_w4"
OUT = "/workspace/wintermall-dr4/qa_wave4_characters_clay_wire.jpg"

im_final = Image.open(os.path.join(TMP, "final.png")).convert("RGB")
im_clay  = Image.open(os.path.join(TMP, "clay.png")).convert("RGB")
im_wire  = Image.open(os.path.join(TMP, "wire.png")).convert("RGB")
labels = [
    "HANK HERO (1.86m)",
    "ZOMBIE SHOPPER (1.76m)",
    "MALL STAFF (1.80m)",
    "SANTA MANIAC (2.27m)",
    "BLACK KNIGHT (2.22m)",
]
portraits = [(Image.open(os.path.join(TMP, f"portrait_{i}.png")).convert("RGB"), labels[i]) for i in range(5)]

W = 1600
hdr_h = 34
sil_h = 150
total_h = hdr_h + 520 + hdr_h + 380 + hdr_h + 520 + hdr_h + 520 + hdr_h + sil_h + 16
sheet = Image.new("RGB", (W, total_h), (18, 22, 28))
draw = ImageDraw.Draw(sheet)

y = 0
def add_banner(text):
    global y
    draw.rectangle([0, y, W, y + hdr_h], fill=(24, 30, 40))
    draw.text((16, y + 10), text, fill=(235, 240, 248))
    y += hdr_h

add_banner("PASS 1: WAVE 4 FINAL PBR (5 Characters incl. NEW Black Knight Boss + Flammenschwert | JPEG 512px Q84 + Wired AO)")
sheet.paste(im_final, (0, y)); y += 520

add_banner("PASS 2: CLOSE-UP PORTRAITS (Clear Irises/Pupils/Lids/Brows/Mouths + Gothic Visored Black Knight)")
px = 0
for pim, lbl in portraits:
    sheet.paste(pim, (px, y))
    draw.rectangle([px + 6, y + 6, px + 215, y + 30], fill=(15, 18, 24))
    draw.text((px + 12, y + 12), lbl, fill=(255, 214, 120))
    px += 320
y += 380

add_banner("PASS 3: MATTE CLAY SILHOUETTE & GROUNDING CHECK (All Boots Strictly Z=0.0)")
sheet.paste(im_clay, (0, y)); y += 520

add_banner("PASS 4: WIREFRAME TOPOLOGY & MOBILE TRIANGLE BUDGET CHECK")
sheet.paste(im_wire, (0, y)); y += 520

add_banner("PASS 5: 360px SILHOUETTE READABILITY CHECK")
sil = im_clay.resize((360, 117), Image.Resampling.LANCZOS)
sx = (W - 360) // 2
draw.rectangle([sx - 3, y + 10, sx + 363, y + 130], outline=(240, 160, 50), width=2)
sheet.paste(sil, (sx, y + 13))

sheet.save(OUT, "JPEG", quality=92)
print(f"[QA SHEET SAVED] {OUT} ({W}x{total_h})")
