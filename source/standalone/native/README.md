# 퇴비 비교실 Windows 실행기

압축을 전체 해제한 뒤 Windows 10·11 x64에서는 최상위 `퇴비비교실.exe`를 열면 계산기와 도우미가 기본 브라우저에서 열립니다. 창을 닫으면 추론 엔진도 종료됩니다. 웹브라우저와 Windows 실행기는 똑같은 모델과 분류 기준을 사용합니다. 질문은 PC의 내장 모델로 처리됩니다. 처음에는 이 PC에서만 접속할 수 있습니다. 처음 자유 질문을 입력하면 브라우저판에 딸린 모델 파일을 읽어 지문을 검증하고 Windows 사용자 캐시에 모델을 다시 구성합니다. 다음 실행에서 이 캐시를 재사용합니다. Q3_K_M 모델의 경우 약 347MB가 필요합니다. 캐시 경로는 `%LOCALAPPDATA%\CompostCalculator\models`이고, 프로그램 종료 후 지워도 됩니다. 빠른 질문에는 모델을 읽지 않습니다.

## 휴대폰으로 연결

1. PC와 휴대폰을 같은 신뢰하는 Wi-Fi 또는 개인 핫스팟에 연결합니다. 인터넷 회선은 필요하지 않습니다.
2. PC 화면 상단의 **휴대폰 연결**을 열고 필요한 경우 Wi-Fi 주소를 선택한 뒤 **휴대폰 초대장 만들기**를 누릅니다.
3. 휴대폰 기본 카메라로 QR을 스캔하거나 표시된 주소 전체를 브라우저에 입력합니다. 열린 화면에서 **이 휴대폰 연결하기**를 누르면 시작됩니다. 모델은 PC에서 실행됩니다.
4. PC 화면의 **연결 종료**를 누르거나 실행 창을 닫으면 공유가 끝납니다. 한 번의 초대는 한 브라우저에만 연결되며, 초대 시작 후 30분이 지나면 자동으로 종료됩니다.

초대 주소는 암호화되지 않은 로컬 HTTP를 사용하므로 개인용 또는 기관에서 허용한 신뢰 네트워크에서 사용하세요. Windows 방화벽 알림이 표시되면 신뢰하는 개인 네트워크에 한해 이 앱의 연결을 허용합니다. 게스트 Wi-Fi가 기기 간 접속을 차단하는 경우 개인 핫스팟으로 연결할 수 있습니다. 프로그램은 공유기 포트나 방화벽 설정을 바꾸지 않습니다.

## 배포자 빌드

Linux x64 호스트에서 고정 llama.cpp b7966 원본 코드로 Windows 추론 엔진을 빌드하고 기존 브라우저판에 Windows 실행기를 추가합니다. 압축 파일을 받는 사용자는 Python, Go, Ollama 또는 인터넷을 준비할 필요가 없습니다. 참조 배포 파일의 Go 버전은 1.27.4입니다.

```sh
JOBS=4 bash rebuild-runtime.sh /tmp/compost-engine
python3 add-to-release.py --stage /path/to/browser-stage \
  --engine /tmp/compost-engine/runtime/llama-server.exe \
  --baseline /tmp/compost-engine/runtime/llama-server-baseline.exe \
  --model-tag qwen3:0.6b-q3_k_m \
  --vectors /path/to/browser-stage/llm/prototypes.js --rebuilt-engines
```

참조 배포 바이너리를 로컬에서 재사용할 때는 `--rebuilt-engines`를 생략하면 고정된 SHA-256을 확인합니다. 위 재빌드 경로에서는 빌드 스크립트가 소스와 컴파일러 SHA-256을 검증하고 결과물 실제 해시를 `licenses/native/binary-sha256.json`에 남깁니다. 구형 x64 CPU 호환용 엔진은 `--baseline`에 지정합니다. 이 파일을 생략한 개발 빌드는 AVX2·FMA·F16C·BMI2 기반 PC만 지원합니다. `--go`로 유지관리자의 Go 실행 파일을 지정할 수 있습니다. 앱 파일은 루트에, 추론 엔진은 `engine/`, 모델 식별과 공유 데이터 위치는 `weights/model.json`에 있습니다. 마이크로소프트 런타임이나 별도 DLL은 배포하지 않습니다.

브라우저판 루트의 `llm/inventory.js`, `llm/prototypes.js`, `llm/model-*.js`가 하나의 모델 해시를 사용해야 합니다. 모델이 바뀌면 해당 파일과 분류 평가를 함께 갱신합니다. 소스 검증 참고용 Windows 실행 파일, 빌드 도구, 라이선스 출처는 `NOTICE/engine-provenance.txt`에 있습니다.
