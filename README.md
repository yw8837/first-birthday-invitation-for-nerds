# 개발자를 위한 모바일 돌잔치 초대장

오픈소스 청첩장 템플릿 [nerdkim/wedding-invitation-for-nerds](https://github.com/nerdkim/wedding-invitation-for-nerds)를 **돌잔치 초대장**으로 고쳐서, 둘째 하민이의 첫돌에 실제로 쓴 저장소입니다.

- 운영 중인 초대장: **https://hamin.studioyeolmae.com**
- 만든 과정 처음부터 끝까지: **[docs/제작-과정.md](docs/제작-과정.md)**

| 기본 판 | 개발자 판 | 터미널 판 |
|---|---|---|
| ![기본 판](media/shot-main.jpg) | ![개발자 판](media/shot-developer.jpg) | ![터미널 판](media/shot-terminal.jpg) |
| 손글씨 느낌의 따뜻한 초대장 | 코드 편집기·git 로그·CI처럼 읽는 초대장 | 부팅 화면부터 시작하는 초대장 |

세 판을 이어 본 맛보기 영상(소리 없음): [media/teaser.mp4](media/teaser.mp4)

## 원본에서 달라진 점

- 결혼식 문구와 구성을 돌잔치용으로 전부 교체: 아기 소개 카드, 자라는 동안(100·200·300일), 생일과 돌잔치 날을 구분한 달력
- 신랑·신부 프로필과 계좌 안내 제거
- 터미널 판의 ASCII 하트를 케이크로, 개발자 판의 git 로그를 아기의 실제 사건들로
- 사진첩 위 큰 사진이 쪽마다 바뀌는 기능
- 방명록 서버를 Cloudflare Worker + D1으로 새로 작성(`static/worker/`), 관리 화면 `/admin` 포함
- 화면에 떠 있는 방명록 버튼, 표지의 판 전환 버튼
- 좁은 폰 화면(320~412px)에서 줄이 잘리거나 넘치던 곳 수정
- 빌드 후 안 쓰는 사진을 빼고 올리는 배포 스크립트(`static/publish.sh`)
- 초대장을 세로 영상으로 녹화하는 도구(`tools/video/`)

## 내 돌잔치 초대장으로 쓰기

아래 명령은 PowerShell 7(`pwsh`) 기준입니다. 빌드 스크립트 자체는 Windows PowerShell 5.1에서도 돌게 되어 있지만, 한글이 들어간 스크립트를 5.1이 잘못 읽는 일이 있어 7을 권합니다. macOS·Linux는 `build.sh`를 씁니다(이쪽은 돌잔치용 수정이 반영되지 않은 원본 그대로입니다).

```powershell
cd static
Copy-Item invitation.hamin.conf.example invitation.conf   # 이름·날짜·장소·사진을 내 것으로 고치기
pwsh -NoProfile -File ./build.ps1                          # dist 폴더에 결과가 생김
./startup.ps1                                              # http://localhost:8080 에서 미리보기
```

- 설정 항목 설명과 사진 넣는 법은 [static/README.md](static/README.md)(원본 안내서)에 있습니다. 설정 이름은 원본 그대로라 `GROOM_*`은 아빠, `BRIDE_*`는 엄마, `WEDDING_AT`은 돌잔치 날짜로 읽으면 됩니다.
- 설정 파일로 바뀌지 않고 소스에 직접 적혀 있는 하민이네 내용이 있습니다. 내 초대장으로 쓰려면 이것도 고쳐야 합니다: 카카오톡 미리보기 설명(`src/main.html`·`developer.html`·`terminal.html`의 `og:description`), 초대 글과 "자라는 동안" 문구(`src/main.html`), 개발자 판 git 로그(`src/developer.html`), 터미널 판 문구(`src/js/terminal.js`), 사진첩 위 큰 사진 목록(`src/js/main.js`의 `GALLERY_FEATURE` — 2·3쪽용 사진은 저장소에 없으니 사진첩을 2쪽 이상으로 늘릴 때 꼭 바꿔야 합니다).
- `dist` 폴더는 정적 파일이라 아무 호스팅에나 올리면 됩니다. 방명록까지 쓰려면 Cloudflare가 필요합니다.
  1. `npx wrangler d1 create <DB 이름>`으로 D1 데이터베이스를 만들고, 나온 ID를 `static/wrangler.jsonc`의 `database_id`에 넣습니다. 같은 파일의 `name`, `database_name`, `routes`의 도메인(지금은 하민이네 주소)도 내 것으로 바꿉니다.
  2. `npx wrangler d1 execute <DB 이름> --remote --file=worker/schema.sql`로 표를 만듭니다.
  3. `npx wrangler secret put ADMIN_KEY`로 관리 비밀번호를 넣습니다.
  4. `static/publish.sh`를 실행합니다.
- 카카오톡 공유 버튼은 `KAKAO_JS_KEY`가 있어야 카드로 나갑니다. 없으면 폰의 기본 공유 창을 띄우고, 그것도 안 되는 환경에서는 주소를 복사합니다.

## 들어 있지 않은 것

실제 설정 파일, 지도·카카오 키, 방명록 관리 비밀번호, 데이터베이스 ID는 저장소에 없습니다.
하민이 사진은 11장(표지 1장, 사진첩 위 큰 사진 1장, 사진첩 한 쪽 9장)만 넣었고 나머지 자리는 원본의 예시 사진입니다.

반대로 초대장에 원래 공개돼 있는 내용(가족 이름, 돌잔치 날짜와 장소, 아기 생일과 이른둥이 이야기)은 예시 설정과 문서, 화면 컷에 그대로 들어 있습니다.

## 라이선스

코드는 MIT입니다. 원본 저작권 표시를 [LICENSE](LICENSE)에 그대로 두었습니다. 원본 안내문은 [docs/원본-README.md](docs/원본-README.md)에 있습니다.

- `static/src/assets/ai/`의 AI 서비스 로고는 각 상표권자에게 권리가 있으며 MIT 범위가 아닙니다.
- 글꼴(Gowun Batang, Gowun Dodum, JetBrains Mono, Gaegu, IBM Plex Sans KR)은 Google Fonts에서 불러오며 SIL Open Font License를 따릅니다.
- `static/src/photos/h*.jpg`와 `media/`의 화면·영상에 나오는 아기 사진은 가족 사진이라 MIT 범위가 아닙니다. 다른 곳에 쓰지 말아 주세요.

원본을 만들어 공개해 주신 [NerdKim](https://nerd.kim/) 님께 감사드립니다.
