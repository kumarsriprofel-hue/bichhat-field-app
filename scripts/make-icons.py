# Draws the app icon (same design as public/icon.svg) as PNG at 192 and 512 px.
from PIL import Image, ImageDraw
import sys
for size in (192, 512):
    k = size / 512
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(96 * k), fill='#0b5d4b')
    d.polygon([(40 * k, 330 * k), (170 * k, 210 * k), (342 * k, 210 * k), (472 * k, 330 * k)], fill='#c9a66b')
    d.rectangle([170 * k, 196 * k, 342 * k, 214 * k], fill='#7a5a2b')
    d.rectangle([40 * k, 350 * k, 472 * k, 420 * k], fill='#5fb3d9')
    d.ellipse([212 * k, 86 * k, 300 * k, 174 * k], outline='white', width=max(2, int(22 * k)))
    d.line([256 * k, 174 * k, 256 * k, 210 * k], fill='white', width=max(2, int(22 * k)))
    im.save(f'public/icon-{size}.png')
print('icons ok')
