import type { APIRoute } from 'astro';
import {
  brands,
  categories,
  exchangeRates,
  formatBrandLabel,
  formatKrw,
  formatKstDate,
  getAbsoluteUrl,
  getAllComparisons,
  priceMeta,
} from '../lib/pricing';

export const GET: APIRoute = ({ site }) => {
  const comparisons = getAllComparisons();
  const saleCount = comparisons.filter((c) => c.hasAnySale).length;
  const updatedDateKo = formatKstDate(priceMeta.updatedAt);

  const lines: string[] = [
    '# 글로벌 패스트패션 직구 가격 비교 인덱스',
    '',
    `> ${updatedDateKo} 기준 마시모두띠, 코스(COS), 아르켓(ARKET), 유니클로(UNIQLO), H&M 5개 브랜드 ${categories.length}개 카테고리 ${comparisons.length}개 SKU의 6개국(KR, US, JP, GB, DE, ES) 정가·세일가를 원화(KRW)로 환산 비교하는 정적 웹 서비스입니다.`,
    '',
    '## 핵심 페이지',
    `- [전체 비교표](${getAbsoluteUrl('/', site)}): 50개 SKU 카테고리·세일 우선 필터링`,
    `- [세일 특가 모아보기](${getAbsoluteUrl('/sales/', site)}): 현재 해외 공홈 세일 진행 중 ${saleCount}건`,
    `- [품번 입력 비교기](${getAbsoluteUrl('/lookup/', site)}): 품번 조회 및 미등록 품번 환율·면세 계산기`,
    `- [계산 기준 및 이미지 정책](${getAbsoluteUrl('/about/', site)}): 환율 공식, 면세 한도, 이미지 핫링킹 리스크 판단`,
    '',
    '## 데이터 기준 및 면세 한도',
    `- 업데이트: ${priceMeta.updatedAt} (매일 04:00 KST 자동 갱신)`,
    `- 데이터 소스: FX=${exchangeRates.source}, Prices=${priceMeta.source} (MVP 샘플=${priceMeta.isMockData})`,
    `- 기준 환율: USD ${exchangeRates.ratesToKrw.USD} KRW, JPY ${exchangeRates.ratesToKrw.JPY} KRW, GBP ${exchangeRates.ratesToKrw.GBP} KRW, EUR ${exchangeRates.ratesToKrw.EUR} KRW`,
    '- 목록통관 면세 한도: 미국(US) $200 이하 / 일본·영국·독일·스페인 등 그 외 국가 $150 이하',
    '',
    '## 브랜드별 비교 페이지',
    ...brands.map(
      (b) => `- [${formatBrandLabel(b)}](${getAbsoluteUrl(`/brands/${b.id}/`, site)}): ${b.summary}`
    ),
    '',
    '## SKU별 상세 가격 비교',
    ...comparisons.map(
      (c) =>
        `- [${c.brand.name} ${c.product.nameKo} (${c.product.lookupCode})](${getAbsoluteUrl(`/products/${c.product.slug}/`, site)}): [${c.product.categoryKo}]${c.hasAnySale ? ` [SALE 최대 -${c.maxSalePercent.toFixed(0)}%]` : ''} 최저가 ${c.lowestCountry.country.nameKo} ${c.lowestCountry.localFormatted} (약 ${formatKrw(c.lowestCountry.krwPrice)}), 한국(${formatKrw(c.krPriceKrw)}) 대비 ${c.lowestCountry.discountPercent.toFixed(1)}% 저렴`
    ),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
