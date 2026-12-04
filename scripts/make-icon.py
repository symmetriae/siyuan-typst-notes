from PIL import Image, ImageDraw, ImageFont
import os

size = 160
img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
# rounded square background
d.rounded_rectangle([4, 4, size - 4, size - 4], radius=34, fill=(28, 100, 242, 255))
# subtle top highlight
d.rounded_rectangle([4, 4, size - 4, 78], radius=34, fill=(52, 127, 255, 255))
# white T
font = None
for path in [
    r"C:\Windows\Fonts\georgiab.ttf",
    r"C:\Windows\Fonts\timesbd.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
]:
    if os.path.exists(path):
        font = ImageFont.truetype(path, 104)
        break
text = "T"
if font:
    box = d.textbbox((0, 0), text, font=font)
    w = box[2] - box[0]
    h = box[3] - box[1]
    d.text(((size - w) / 2 - box[0], (size - h) / 2 - box[1] - 4), text, font=font, fill=(255, 255, 255, 255))
else:
    d.rectangle([44, 44, 116, 60], fill=(255, 255, 255, 255))
    d.rectangle([72, 44, 88, 118], fill=(255, 255, 255, 255))
img.save("icon.png")
print("icon.png", os.path.getsize("icon.png"))
