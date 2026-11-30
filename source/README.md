# 퇴비 비교실

농촌진흥청 국립농업과학원 농업환경 실태조사를 활용해 만든 모바일 구매 비교 도구입니다. 시설재배지 검정표의 유기물과 유효인산을 함께 읽고, 두 구매안으로 들여오는 총인산과 비용을 비교합니다. 2024년 표토 1,366개 지점과 별도 비료사용 조사 511개 지점의 집계를 사용합니다. 퇴비의 총인산 투입량은 토양검정의 유효인산 농도와 단위와 의미가 다릅니다.

## 농가용 실행본

**`compost-standalone-v3.8.2.zip`**을 받으세요. ZIP을 풀면 **`퇴비비교실.exe` 하나**가 나옵니다. Windows 10·11 x64에서는 이 파일을 더블클릭하면 기본 브라우저에 계산기가 열립니다. 언어모델과 조사 자료는 실행 파일 안에 들어 있습니다. 최초 실행을 위해 PC의 시스템 드라이브에 약 1 GB의 여유 공간을 준비하세요.

| 사용할 환경 | 시작 방법 |
| --- | --- |
| Windows PC | ZIP에서 `퇴비비교실.exe`를 꺼내 더블클릭합니다. 다른 Windows PC로 옮길 때도 이 파일 하나만 복사하면 됩니다. |
| 휴대폰·브라우저 단독 모드 | 처음 인터넷에 연결하여 배포 사이트에서 **휴대폰 모델 받기 → 이 휴대폰에 모델 받기**를 누릅니다. 약 347 MB를 한 번 저장합니다. 중단했다면 같은 브라우저에서 이어받을 수 있습니다. 모델과 화면 준비가 끝나면 같은 브라우저·같은 주소에서 오프라인으로 열 수 있습니다. |
| 인터넷 없는 현장의 Windows PC와 휴대폰 | 같은 Wi-Fi에서 PC의 **휴대폰 연결 → 휴대폰 초대장 만들기**를 누릅니다. 휴대폰으로 QR을 읽고 **이 휴대폰 연결하기**를 선택합니다. 마치면 PC의 **연결 종료**를 누릅니다. |

이번 배포본에서는 Windows ZIP과 모바일 정적 웹 ZIP을 별도로 제공합니다. 모바일 ZIP의 전체 폴더를 HTTPS 정적 웹서버에 올린 다음 `/mobile/`을 열면 내장 모델을 한 번 저장할 수 있습니다. Windows 실행 중 같은 Wi-Fi에서 QR 초대장으로 접속하는 방법도 제공합니다.

## 처음 사용하기

1. 앱에서 **예시로 먼저 체험하기**를 누릅니다. 예시 두 제품의 포대 수 기준 총인산 투입량은 A 8 kg, B 12 kg입니다.
2. **같은 유기물로 다시 보기**를 누릅니다. 예시의 유기물 공급량을 맞추면 A 8 kg, B 6 kg으로 바뀝니다.
3. **퇴비 도우미**를 열고 “같은 유기물로 바꾸니 왜 달라졌나요?”라고 물어보세요. 처음 문장으로 질문하면 PC가 같은 폴더의 모델을 읽어 들입니다. 답은 현재 입력한 구매안과 앱의 자료를 바탕으로 표시합니다. 질문 버튼을 누르면 바로 안내를 볼 수 있습니다.
4. 내 제품으로 바꾸려면 비교 화면에서 포대 무게, 성분표와 가격을 입력합니다. 한 장 안내서는 화면의 **사용방법 PDF**에서 열 수 있습니다.

## 휴대폰에서 사용하기

- 첫 화면에서 **예시로 먼저 체험하기**, **퇴비 비교하기**, **검정표 읽기**를 선택하세요. 휴대폰에서는 하단 메뉴로 작업을 오갈 수 있습니다.
- 모델 받기 창에서 버튼이 반응하지 않으면 **다른 브라우저에서 열기 → 주소 복사**를 누른 뒤 Safari 또는 Chrome에 붙여넣으세요. ZIP 파일을 따로 받으려면 홈의 **프로그램 다운로드 → Windows ZIP 내려받기**를 선택하세요.
- 검정표가 있으면 유기물(g/kg)과 유효인산(mg/kg)을 입력합니다. 검정표가 없어도 구매안을 비교할 수 있습니다.
- 포대 수나 같은 유기물 공급량을 기준으로 A·B의 살포량, 인산, 비용을 비교합니다. 같은 유기물 기준에는 현물 기준 유기물 실측값이 필요합니다.
- 제품 인산 함량을 모르면 실태조사 분포로 범위를 표시합니다. 실제 제품의 성분은 해당 제품의 자료로 확인하세요.
- 휴대폰 단독 모드는 기기 안에서 질문을 처리합니다. PC 연결 모드는 같은 Wi-Fi의 PC가 질문을 처리합니다. 화면에서 계산한 결과를 인쇄하거나 기기의 PDF 저장 기능으로 보관할 수 있습니다.

## 다운로드와 질문 기능

Windows 실행 파일은 포함된 자료를 검증한 뒤 사용자 캐시 `%LOCALAPPDATA%\CompostCalculator`에 자동으로 준비합니다. `releases`에는 버전별 앱 파일이, `models`에는 질문에 사용할 가중치가 들어갑니다. 같은 모델의 검증된 캐시가 있으면 재사용합니다. 앱을 모두 종료한 후 이 캐시를 삭제할 수 있으며, 다음 실행에서 다시 준비합니다.

도우미는 현재 화면의 두 구매안, 토양검정 입력값, 최근 대화 세 번을 이용해 이어지는 질문에 답합니다. 조건을 바꾸어 묻는 경우에는 같은 계산식으로 두 결과를 비교합니다. 뜻이 분명하지 않은 질문은 내장 모델이 한국어 예시와 비교해 주제를 찾습니다. 두 후보가 비슷하면 사용자가 주제를 고릅니다. 앱은 현재 입력한 값으로 퇴비 무게·총인산·비용을 계산하고 조사 자료를 함께 설명합니다. 대화는 화면을 닫거나 새로 고치면 사라집니다. [도우미 사용법](챗봇_사용법.txt)

## 유지관리자용 빌드

웹 배포와 소스 ZIP 생성에는 Node.js 22 이상, Python 3.11 이상을 사용합니다. 농가에서는 이러한 개발 도구를 설치할 필요가 없습니다.

```sh
npm test
npm run pages
```

위 명령으로 웹 화면과 휴대폰 오프라인 셸, 개발자 소스 ZIP을 만듭니다. 휴대폰 셸은 wllama 2.3.7을 사용합니다. 최초 웹 빌드는 `standalone/assets.json`에 고정한 npm 런타임 패키지만 내려받습니다. 일반 빌드는 모델 없이 완료됩니다. 아래 GitHub Pages 릴리스 배포만 모바일 직접 다운로드용 모델을 따로 추가합니다. 이미 받은 npm tarball이 있다면 `COMPOST_MOBILE_WLLAMA_TGZ`로 경로를 지정할 수 있습니다. GitHub Release용 ZIP에는 모델을 내장한 Windows x64 실행 파일 하나가 들어갑니다. 이를 만들려면 Linux x86-64에서 Go 1.27.4, CMake와 GNU Make를 준비하고 다음을 실행합니다.

```sh
bash standalone/native/rebuild-runtime.sh release-build/windows
python3 standalone/build.py --windows-engine release-build/windows/runtime/llama-server.exe \
  --windows-baseline release-build/windows/runtime/llama-server-baseline.exe --rebuilt-engines
python3 standalone/check_release.py release-build/compost-standalone-v3.8.2.zip
```

- PC에서 추론에 사용하는 모델은 Qwen3-0.6B Q3_K_M이며, 원본 가중치 크기는 약 331 MiB입니다. 고정된 원본 URL과 SHA-256은 `standalone/assets.json`, 라이선스는 `standalone/licenses/`에 있습니다.
- `public-site/`에는 웹 페이지와 휴대폰 셸(`/mobile/`)·GitHub 소스 ZIP이 생성됩니다.
- `release-build/compost-standalone-v3.8.2.zip`에는 모델, 추론 엔진, 농가 화면과 라이선스가 함께 들어갑니다. 빌드가 입력 파일 해시를 확인합니다. 실행 파일은 빌드 시 고정된 SHA-256과 내부 ZIP의 해시를 비교합니다. 휴대폰이 내부 모델을 읽을 수 있도록 바깥 ZIP의 EXE는 ZIP_STORED로 기록합니다.
- 계산기 소스와 웹 배포물은 모델을 별도로 보관합니다. GitHub의 Release 파일로 완성된 ZIP을 배포합니다.

## GitHub에 공개하기

저장소 루트에 소스를 올리고 **Settings → Pages → Build and deployment → Source → GitHub Actions**를 선택합니다. 기본 브랜치가 `main`이 아니면 `.github/workflows/pages.yml`의 브랜치 이름을 바꾸세요.

- 첫 릴리스 전에는 `main`에 푸시하면 경량 웹 화면을 배포합니다. 휴대폰에서 직접 받을 모델이 없는 상태에서는 파일 가져오기와 PC 연결을 사용할 수 있습니다.
- `v3.8.2` 형식의 버전 태그를 푸시하면 **Build standalone release**가 모델 내장 실행본과 SHA-256 파일을 만들어 해당 Release에 올리고, 같은 태그의 Pages 배포를 요청합니다. 직접 만든 Release라면 **Deploy farmer interface to GitHub Pages**가 버전과 일치하는 `compost-standalone-v버전.zip` 첨부 파일을 확인합니다.
- 정식 Pages 배포는 `standalone/assets.json`에 고정한 원본 모델을 받아 전체 해시와 조각별 해시를 검사한 뒤, 약 347 MB를 `mobile/model-parts/000.bin`부터 `055.bin`까지 나누어 게시합니다. 앱은 사용자가 모델 받기를 선택할 때 이 파일을 저장합니다. 일반 페이지 방문이나 서비스 워커 설치로 모델을 내려받지 않습니다.
- 릴리스가 있는 저장소에서는 평소 `main` 푸시에 테스트와 경량 빌드만 실행해 기존 Pages 배포를 유지합니다. 새 태그를 발행하면 사이트 전체를 다시 배포합니다. Windows ZIP은 그대로 두고 웹 화면만 고쳤다면 **Deploy farmer interface to GitHub Pages → Run workflow**에서 수정 내용이 들어 있는 브랜치(보통 `main`)를 선택하세요. 해당 브랜치의 앱 버전과 일치하는 공개 릴리스가 있으면 최신 웹 화면과 같은 모델 조각을 다시 배포합니다. GitHub Pages는 배포 때 전체 사이트를 교체하므로 이때는 56개 모델 파일도 함께 올라갑니다.

직접 Pages 폴더를 준비하려면 `npm run pages` 후 `python3 scripts/stage_phone_model.py`를 실행합니다. 이미 받은 검증된 GGUF를 사용하려면 `--model /경로/모델.gguf`를 붙이세요. 사용자에게 통합 ZIP 다운로드 링크를 표시할 다른 배포 환경에서는 빌드 시 `COMPOST_STANDALONE_URL`에 다운로드 주소를 지정할 수 있습니다.

## 서버에서 실행하기

로컬 HTTP 서버에서 확인하려면 `npm run build` 후 `npm run dev`를 실행하고 `http://localhost:4173`을 엽니다. Cloudflare Workers에 배포하려면 빌드 이후 `wrangler.example.jsonc`를 `wrangler.jsonc`로 복사하고 `npx wrangler deploy`를 실행합니다.

## 구성

| 경로 | 내용 |
| --- | --- |
| `app/` | 농가용 화면, 비교 계산, 그림과 한 장 사용법 PDF |
| `worker/server.mjs` | 웹 화면과 다운로드 파일 제공 |
| `tests/` | 정적 파일 제공과 배포본 구성 검증 |
| `scripts/` | 로컬 미리보기, 웹 빌드와 ZIP 생성 |
| `NOTICE.md` | 데이터·캐릭터·글꼴의 출처와 이용 조건 |

공개하거나 포크할 때 [출처와 이용 조건](NOTICE.md)을 함께 제공하세요.
