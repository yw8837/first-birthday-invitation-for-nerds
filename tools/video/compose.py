# 녹화본(1080x1920)을 릴스용(안전 영역 안에 폰 화면을 띄우고 위에 판 이름)과 스레드용(화면 꽉 채움)으로 내보낸다.
# 쓰는 법: python compose.py <작업 폴더> <결과 폴더>
import sys, os, subprocess
from PIL import Image, ImageDraw, ImageFont, ImageFilter
W, H = 1080, 1920
PW, PH = 792, 1408; PX, PY = (W - PW) // 2, 262; RAD = 54
work, outdir = sys.argv[1], sys.argv[2]; os.makedirs(outdir, exist_ok=True)
FB = 'C:/Windows/Fonts/malgunbd.ttf'; FR = 'C:/Windows/Fonts/malgun.ttf'
SITE = 'hamin.studioyeolmae.com'
THEME = {  # 배경 위·아래 색, 제목 색, 보조 글자 색, 테두리 색
    'main': ((250, 240, 235), (243, 222, 220), (150, 62, 84), (150, 120, 120), (255, 255, 255), '기본 판', '따뜻한 손글씨 초대장'),
    'developer': ((16, 20, 30), (9, 12, 18), (138, 180, 248), (140, 150, 170), (48, 56, 72), '개발자 판', '코드 편집기처럼 읽는 초대장'),
    'terminal': ((6, 14, 9), (2, 6, 4), (92, 220, 140), (110, 150, 125), (30, 70, 45), '터미널 판', '부팅부터 시작하는 초대장'),
}
def run(a):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y'] + a)
    if r.returncode: sys.exit('ffmpeg 실패: ' + ' '.join(a[-3:]))
def bg(name):
    top, bot, c1, c2, edge, title, sub = THEME[name]
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H): d.line([(0, y), (W, y)], fill=tuple(round(top[i] + (bot[i] - top[i]) * y / H) for i in range(3)))
    sh = Image.new('L', (W, H), 0); ImageDraw.Draw(sh).rounded_rectangle([PX - 4, PY + 14, PX + PW + 4, PY + PH + 26], RAD + 6, fill=110)
    im.paste(Image.new('RGB', (W, H), (0, 0, 0)), (0, 0), sh.filter(ImageFilter.GaussianBlur(26)))
    d = ImageDraw.Draw(im); d.rounded_rectangle([PX - 6, PY - 6, PX + PW + 6, PY + PH + 6], RAD + 6, fill=edge)
    f1 = ImageFont.truetype(FB, 46); f2 = ImageFont.truetype(FR, 28)
    t = '하민이의 첫돌 초대장 · ' + title
    d.text(((W - d.textlength(t, font=f1)) / 2, 150), t, font=f1, fill=c1)
    s = sub + '  |  ' + SITE
    d.text(((W - d.textlength(s, font=f2)) / 2, 213), s, font=f2, fill=c2)
    p = os.path.join(work, f'bg_{name}.png'); im.save(p); return p
mask = Image.new('L', (PW, PH), 0); ImageDraw.Draw(mask).rounded_rectangle([0, 0, PW - 1, PH - 1], RAD, fill=255)
mp = os.path.join(work, 'mask.png'); mask.save(mp)
ENC = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-maxrate', '9M', '-bufsize', '18M', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-r', '30', '-movflags', '+faststart', '-an']
def dur(p): return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p]))
def reels(src, name, out):
    run(['-i', src, '-loop', '1', '-i', bg(name), '-loop', '1', '-i', mp, '-filter_complex',
         f'[0:v]scale={PW}:{PH}:flags=lanczos,format=rgba[v];[2:v]format=gray[m];[v][m]alphamerge[p];[1:v][p]overlay={PX}:{PY},scale=out_range=tv,format=yuv420p', '-t', f'{dur(src):.3f}'] + ENC + [out])
def threads(src, out): run(['-i', src, '-vf', 'scale=1080:1920:flags=lanczos:in_range=pc:out_range=tv,format=yuv420p'] + ENC + [out])
def join(parts, out, fade=0.5):
    ins = []; [ins.extend(['-i', p]) for p in parts]
    fc, last, off = [], '[0:v]', 0
    for i in range(1, len(parts)):
        off += dur(parts[i - 1]) - fade; fc.append(f'{last}[{i}:v]xfade=transition=fade:duration={fade}:offset={off:.3f}[x{i}]'); last = f'[x{i}]'
    run(ins + ['-filter_complex', ';'.join(fc), '-map', last] + ENC + [out])
NAMES = {'main': '기본판', 'developer': '개발자판', 'terminal': '터미널판'}
for n, kor in NAMES.items():
    src = os.path.join(work, f'full_{n}.mp4')
    reels(src, n, os.path.join(outdir, f'초대장_릴스_{kor}.mp4')); threads(src, os.path.join(outdir, f'초대장_스레드_{kor}.mp4')); print(kor, '끝')
rp, tp = [], []
for n in NAMES:
    src = os.path.join(work, f'teaser_{n}.mp4'); a = os.path.join(work, f'tr_{n}.mp4'); b = os.path.join(work, f'tt_{n}.mp4')
    reels(src, n, a); threads(src, b); rp.append(a); tp.append(b)
join(rp, os.path.join(outdir, '초대장_릴스_맛보기.mp4')); join(tp, os.path.join(outdir, '초대장_스레드_맛보기.mp4')); print('맛보기 끝')
