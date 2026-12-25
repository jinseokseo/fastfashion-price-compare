# 글로벌 패스트패션 직구 가격 비교 (`fastfashion-price-compare` v3 Dynamic)

Google Cloud Run + Cloud Firestore + Firebase Auth 기반의 **동적 SSR 풀스택** 글로벌 패스트패션 직구 가격 비교 웹 애플리케이션입니다.

## 주요 변경점 (정적 GitHub Pages → 동적 SSR)
- **실시간 환율 자동 캐싱:** 서버에서 Frankfurter(ECB) API로 실시간 환율을 조회하고 Firestore에 **1시간 TTL**로 캐싱합니다. (로그인 후 상단 버튼으로 즉시 강제 새로고침 가능)
- **데일리 크론 불필요:** 기존 GitHub Actions 매일 04:00 KST 스케줄(`update-prices.yml`)을 제거하고 수동 시드 검증용으로 전환했습니다.
- **실시간 DB 반영 + 가격 변동 이력:** 50개 SKU·6개국 가격과 세일 정보를 Firestore(`fastfashion-db`)에 저장하고, 관리자 업데이트 시 재배포 없이 즉시 반영되며 `priceHistory`가 기록됩니다.
- **동적 API 엔드포인트:**
  - `GET /healthz`
  - `GET /api/products?brand=&category=&saleOnly=&duty=&q=&sort=`
  - `GET /api/sales`
  - `GET /api/lookup?brand=&sku=`
  - `POST /api/refresh-fx` (Firebase ID Token 인증 필요)
  - `POST /api/admin/prices` (관리자 Firebase ID Token 인증 필요)
- **개인화 기능 (Google Sign-In):**
  - 관심 상품 저장 및 목표가(KRW) 도달 확인 (`/my/`, `/products/[slug]/`)
  - 미등록 품번 추적 요청 DB 저장 (`/lookup/` → `/my/`)
- **동적 SEO/AEO 유지:** SSR HTML 시맨틱 `<table>`, AEO 자연어 요약, `Schema.org` `Product`/`AggregateOffer` JSON-LD, 동적 `/sitemap-index.xml`, `/sitemap.xml`, `/robots.txt`, `/llms.txt`

## 로컬 실행
```bash
npm install
npm run build
npm start   # http://localhost:8080
```
