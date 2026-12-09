#!/usr/bin/env bash
# 초대장을 빌드해서 클라우드플레어에 올린다. 화면에서 쓰지 않는 사진은 올리지 않는다.
set -e
cd "$(dirname "$0")"
pwsh -NoProfile -File ./build.ps1 >/dev/null
rm -rf dist-deploy && mkdir dist-deploy
cp -r dist/assets dist/css dist/js dist/photos dist/*.html dist-deploy/
python -I -X utf8 - <<'PY'
import os, io
txt = ''
for r, d, fs in os.walk('dist-deploy'):
    for f in fs:
        if f.rsplit('.', 1)[-1].lower() in ('html', 'js', 'css'):
            txt += io.open(os.path.join(r, f), encoding='utf-8', errors='ignore').read()
p = 'dist-deploy/photos'
rm = [f for f in os.listdir(p) if f not in txt]
for f in rm: os.remove(os.path.join(p, f))
print('뺀 사진', len(rm), '남은 사진', len(os.listdir(p)), '파일', sum(len(fs) for r, d, fs in os.walk('dist-deploy')))
PY
npx --yes wrangler@latest deploy 2>&1 | grep -i "success\|custom domain\|error\|binding\|DB" || true
