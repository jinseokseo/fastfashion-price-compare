import type { APIRoute } from 'astro';
import {
  brands,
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
  const updatedDateKo = formatKstDate(priceMeta.updatedAt);

  const lines: string[] = [
    '# 글로벌 패스트패션 직구 가격 비교 인덱스',
    '',
    `> ${updatedDateKo} 기준 마시모두띠, 코스(COS), 아르켓(ARKET), 유니클로(UNIQLO), H&M 주요 ${comparisons.length}개 SKU의 6개국(KR, US, JP, GB, DE, ES) 정가를 원화(KRW)로 환산 비교하는 정적 웹 서비스입니다.`,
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
        `- [${c.brand.name} ${c.product.nameKo} (${c.product.sku})](${getAbsoluteUrl(`/products/${c.product.slug}/`, site)}): 최저가 ${c.lowestCountry.country.nameKo} ${c.lowestCountry.localFormatted} (약 ${formatKrw(c.lowestCountry.krwPrice)}), 한국 공홈(${formatKrw(c.krPriceKrw)}) 대비 ${c.lowestCountry.discountPercent.toFixed(1)}% 저렴`
    ),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
