# 글로벌 패스트패션 직구 가격 비교 (`fastfashion-price-compare`)

별도 백엔드 서버나 DB 없이 **Astro (SSG) + JSON 데이터 + GitHub Actions + GitHub Pages**만으로 운영하는 글로벌 패스트패션 직구 가격 비교 및 SEO/AEO 최적화 웹사이트입니다.

## 대상 브랜드 및 국가
- **브랜드 (5개):** 마시모두띠(Massimo Dutti), 코스(COS), 아르켓(ARKET), 유니클로(UNIQLO), H&M
- **비교 국가 (6개국):** 한국(KR · 기준가), 미국(US), 일본(JP), 영국(GB), 독일(DE), 스페인(ES)
- **면세 한도 판정:** 미국 `$200` 이하 / 그 외 국가 `$150` 이하 (USD 환산 기준 배지 표시)

## 프로젝트 구조
```text
fastfashion-price-compare/
├── .github/workflows/
│   ├── deploy.yml              # GitHub Pages 정적 빌드 및 배포 (push / workflow_run / 수동)
│   └── update-prices.yml       # 매일 04:00 KST(UTC 19:00) 환율·가격 갱신 및 자동 커밋
├── data/
│   ├── products.json           # 브랜드 메타데이터 및 추적 SKU (15개 샘플)
│   ├── prices.json             # 6개국 현지 정가 및 공식 스토어 링크
│   └── exchange_rates.json     # KRW 기준 환율 및 면세 한도 규칙
├── scripts/
│   ├── update_data.py          # 스키마 검증 + 어댑터 실행 + 원자적 JSON 저장 CLI
│   └── adapters/
│       ├── base.py             # 어댑터 인터페이스 + robots.txt/속도제한 HTTP 클라이언트
│       ├── exchange_rate.py    # Mock 어댑터 + Frankfurter(ECB) 무료 API 실연동 어댑터
│       └── price_collectors.py # Mock 어댑터 + 5개 브랜드 실연동 스켈레톤 어댑터
├── src/
│   ├── components/             # BrandNav, DutyBadge
│   ├── layouts/                # BaseLayout (SEO 메타, OG, JSON-LD 주입)
│   ├── lib/pricing.ts          # 원화 환산, USD 면세 계산, AEO 요약, Schema.org 생성
│   ├── pages/
│   │   ├── index.astro         # 전체 비교표(필터·정렬), 환율표, FAQ
│   │   ├── about.astro         # 계산 기준, 법적 원칙, 파이프라인 안내
│   │   ├── brands/[brand].astro# 브랜드별 정적 페이지 (5개)
│   │   ├── products/[slug].astro# SKU별 상세 페이지 (15개, Product/AggregateOffer JSON-LD)
│   │   ├── robots.txt.ts       # AI 크롤러(GPTBot, ClaudeBot, PerplexityBot 등) 허용
│   │   └── llms.txt.ts         # AI 답변 엔진용 요약 인덱스
│   └── styles/global.css       # 미니멀 에디토리얼 디자인 시스템 (Vanilla CSS)
├── astro.config.mjs            # output: 'static' + @astrojs/sitemap
└── package.json
```

## 로컬 실행 및 검증
```bash
npm install
python3 scripts/update_data.py --validate-only
python3 scripts/update_data.py --dry-run
npm run build
npm run preview
```

실시간 ECB 환율(Frankfurter API)을 테스트하려면:
```bash
python3 scripts/update_data.py --live-fx --dry-run
```

## GitHub Actions 변수(선택)
- Repository Settings → Secrets and variables → Actions → **Variables**:
  - `USE_LIVE_FX`: `true` 설정 시 매일 스케줄 실행에서 Frankfurter 무료 환율 API를 호출합니다. (기본값: `false`, MVP 샘플 유지)
  - `DATA_MODE`: `mock`(기본) 또는 `live`(실연동 브랜드 어댑터 구현 후 전환)

## 법적 리스크 최소화 원칙
- 브랜드 상품 이미지를 복제·호스팅하지 않으며 텍스트(브랜드명·상품명·SKU·컬러·가격)와 각 국가 공식 스토어 링크만 제공합니다.
- 초기 MVP는 크롤링 차단을 방지하기 위해 샘플 데이터(`mock-adapter`)로 동작하며, 실연동 어댑터에는 `robots.txt` 확인과 요청 간 최소 2.5초 지연이 적용되어 있습니다.
