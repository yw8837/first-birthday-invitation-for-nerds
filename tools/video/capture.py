# 초대장 한 판을 폰 화면 크기로 열고, 실제 시간으로 스크롤하면서 브라우저가 그린 화면을 그대로 받아 영상으로 만든다.
# 화면을 받아 적는 속도가 느려서(초당 14장쯤), 페이지 안의 시간을 SLOW배 느리게 흘려 찍고 결과를 SLOW배 빠르게 되감는다.
# 쓰는 법: python capture.py <판 이름> <결과 mp4> <이동 속도 px/초> '<멈춤 목록 JSON [[y, 멈춤초], ...]; y=-1은 맨 아래>'
import asyncio, sys, base64, subprocess, os, shutil, time
from playwright.async_api import async_playwright
import json
name, out, speed, stops = sys.argv[1], sys.argv[2], float(sys.argv[3]), json.loads(sys.argv[4])
FPS = 30; VW, VH = 390, 693; DSF = 1080 / VW   # 1080x1919로 찍힌다
SLOW = 5
SLOWJS = '''(() => { const K = %d, D = Date, rn = D.now.bind(D), pn = performance.now.bind(performance), p0 = pn(), d0 = rn();
  const vnow = () => d0 + (rn() - d0) / K;
  performance.now = () => p0 + (pn() - p0) / K;
  class FD extends D { constructor(...a) { if (a.length) super(...a); else super(vnow()); } static now() { return vnow(); } }
  window.Date = FD;
  const st = window.setTimeout, si = window.setInterval, raf = window.requestAnimationFrame;
  window.setTimeout = (f, t, ...a) => st(f, (t || 0) * K, ...a);
  window.setInterval = (f, t, ...a) => si(f, (t || 0) * K, ...a);
  window.requestAnimationFrame = cb => raf(t => cb(p0 + (t - p0) / K));
})();''' % SLOW
BASE = os.environ.get('INV_BASE', 'http://127.0.0.1:8137')
tmp = out + '.frames'; shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
SCROLL = '''([stops, speed]) => new Promise(done => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const move = (y0, y1) => new Promise(r => { const dur = Math.max(700, Math.abs(y1 - y0) / speed * 1000 * 1.25), t0 = performance.now();
    const f = () => { const u = Math.min(1, (performance.now() - t0) / dur), e = u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      window.scrollTo(0, y0 + (y1 - y0) * e); u < 1 ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); });
  (async () => { let y = window.scrollY; for (const [ty, hold] of stops) { if (ty !== y) { await move(y, ty); y = ty; } await wait(hold * 1000); } done(); })(); })'''
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--force-device-scale-factor=1'])
        c = await b.new_context(viewport={'width': VW, 'height': VH}, device_scale_factor=DSF, is_mobile=True, has_touch=True, locale='ko-KR', timezone_id='Asia/Seoul')
        await c.add_init_script(SLOWJS)
        pg = await c.new_page(); cdp = await c.new_cdp_session(pg); frames = []
        pg.on('crash', lambda *_: print('  !! 페이지 죽음', flush=True)); pg.on('pageerror', lambda e: print('  !! 페이지 오류', str(e)[:200], flush=True))
        await cdp.send('Animation.enable'); await cdp.send('Animation.setPlaybackRate', {'playbackRate': 1 / SLOW})
        async def on_frame(e):
            ts = e['metadata']['timestamp'] / SLOW
            if not frames or ts - frames[-1] >= 1 / 50:   # 초당 50장보다 촘촘한 건 버린다(결과는 30장/초)
                frames.append(ts); open(os.path.join(tmp, f'{len(frames):06d}.jpg'), 'wb').write(base64.b64decode(e['data']))
            await cdp.send('Page.screencastFrameAck', {'sessionId': e['sessionId']})
        cdp.on('Page.screencastFrame', lambda e: asyncio.ensure_future(on_frame(e)))
        await cdp.send('Page.startScreencast', {'format': 'jpeg', 'quality': 92, 'everyNthFrame': 1})
        await pg.goto(f'{BASE}/{name}.html', wait_until='load'); t0 = time.time(); m0 = max(0, len(frames) - 1)
        # 터미널 판처럼 처음에 부팅 화면이 도는 판은 본문이 다 펼쳐질 때까지 기다린다
        prev = -1
        for _ in range(200):
            h = await pg.evaluate('document.documentElement.scrollHeight')
            if h > VH + 200 and h == prev: break
            prev = h; print('  높이 기다림', h, len(frames), flush=True); await asyncio.sleep(1.0)
        t1 = time.time(); bottom = h - VH; print('  스크롤 시작', h, len(frames), flush=True)
        st = [[bottom if y < 0 else min(y, bottom), hd] for y, hd in stops]
        await pg.evaluate(SCROLL, [st, speed]); t3 = time.time()
        await cdp.send('Page.stopScreencast'); await asyncio.sleep(0.3); await b.close()
    frames[:] = frames[m0:]
    for i in range(1, m0 + 1): os.remove(os.path.join(tmp, f'{i:06d}.jpg'))
    for i in range(len(frames)): os.rename(os.path.join(tmp, f'{i + 1 + m0:06d}.jpg'), os.path.join(tmp, f'{i + 1:06d}.jpg'))
    print('높이', h, '여는 데', round((t1 - t0) / SLOW, 1), '움직임', round((t3 - t1) / SLOW, 1), '초')
    n = len(frames); span = frames[-1] - frames[0]
    gaps = sorted(b - a for a, b in zip(frames, frames[1:]))
    print(name, '받은 프레임', n, '길이', round(span, 2), '초, 가장 긴 틈', round(gaps[-1], 3), '초, 0.1초 넘는 틈', sum(g > 0.1 for g in gaps))
    with open(os.path.join(tmp, 'list.txt'), 'w') as f:
        for i, (a, b2) in enumerate(zip(frames, frames[1:] + [frames[-1] + 1 / FPS]), 1): f.write(f"file '{i:06d}.jpg'\nduration {max(0.001, b2 - a):.5f}\n")
        f.write(f"file '{n:06d}.jpg'\n")
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', os.path.join(tmp, 'list.txt'), '-vf', f'fps={FPS},scale=1080:1920:flags=lanczos', '-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-pix_fmt', 'yuv420p', out])
    if r.returncode: sys.exit('영상 만들기 실패')
    shutil.rmtree(tmp, ignore_errors=True); print('끝', out)
asyncio.run(main())
