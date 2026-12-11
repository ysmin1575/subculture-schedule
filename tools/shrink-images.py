# 「번호 이름.png|webp」 그림들을 가로 폭에 맞춰 줄여 「번호.webp」로 저장한다.
#   python -I tools/shrink-images.py "<원본 폴더>" "<저장 폴더>" <가로 픽셀>
# 테마팩 표지: site/packs-img 에 200 / 기프트 사진: site/gifts-img 에 96
import os
import re
import sys

from PIL import Image

src, dst, width = sys.argv[1], sys.argv[2], int(sys.argv[3])
os.makedirs(dst, exist_ok=True)
count = total = 0
for name in sorted(os.listdir(src)):
    m = re.match(r'^(\d+) .+\.(png|webp|jpe?g)$', name, re.I)
    if not m:
        continue
    im = Image.open(os.path.join(src, name)).convert('RGBA')
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    out = os.path.join(dst, m.group(1) + '.webp')
    im.save(out, 'WEBP', quality=82, method=6)
    count += 1
    total += os.path.getsize(out)
print(f'{count}장 · {round(total / 1024)}KB → {dst}')
