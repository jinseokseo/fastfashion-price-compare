import type { APIRoute } from 'astro';
import { getLiveCatalogSnapshot } from '../lib/server/catalog-service';
import {
  formatBrandLabel,
  formatKrw,
  formatKstDate,
  getAbsoluteUrl,
} from '../lib/pricing-shared';

export const GET: APIRoute = async ({ url }) => {
  const snapshot = await getLiveCatalogSnapshot();
  const verifiedCount = snapshot.comparisons.filter((c) => c.hasVerifiedPrices).length;
  const saleCount = snapshot.comparisons.filter((c) => c.hasVerifiedPrices && c.hasAnySale).length;
  const updatedDateKo = formatKstDate(snapshot.catalogUpdatedAt);

  const lines: string[] = [
    '# 글로벌 패스트패션 직구 가격 비교 인덱스',
    '',
    `> ${updatedDateKo} 기준 마시모두띠, 코스(COS), 아르켓(ARKET), 유니클로(UNIQLO), H&M 5개 브랜드 ${snapshot.categories.length}개 카테고리 ${snapshot.comparisons.length}개 SKU의 공식 상품 링크와 확인된 실가(현재 ${verifiedCount}건 확인, 샘플 가격 미사용)를 실시간 환율로 원화(KRW) 환산 비교하는 서비스입니다.`,
    '',
    '## 핵심 페이지',
    `- [전체 비교표](${getAbsoluteUrl('/', url)}): ${snapshot.comparisons.length}개 SKU (${verifiedCount}개 실가 확인)`,
    `- [세일 특가 모아보기](${getAbsoluteUrl('/sales/', url)}): 확인된 세일 진행 중 ${saleCount}건`,
    `- [품번·URL 비교기](${getAbsoluteUrl('/lookup/', url)}): 임의 품번 실시간 조회(유니클로)·공식 상세 URL 생성·직접 환율 계산기`,
    `- [계산 기준 및 이미지 정책](${getAbsoluteUrl('/about/', url)}): 환율 공식, 면세 한도, 이미지 핫링킹 리스크 판단`,
    '',
    '## 데이터 기준 및 면세 한도',
    `- 업데이트: ${snapshot.catalogUpdatedAt}`,
    `- 환율 소스: ${snapshot.fx.source} (실시간=${snapshot.fx.isLive})`,
    `- 기준 환율: USD ${snapshot.fx.ratesToKrw.USD} KRW, JPY ${snapshot.fx.ratesToKrw.JPY} KRW, GBP ${snapshot.fx.ratesToKrw.GBP} KRW, EUR ${snapshot.fx.ratesToKrw.EUR} KRW`,
    '- 목록통관 면세 한도: 미국(US) $200 이하 / 일본·영국·독일·스페인 등 그 외 국가 $150 이하',
    '- 가격 원칙: 확인되지 않은 가격은 샘플 수치로 채우지 않고 비워둡니다.',
    '',
    '## 브랜드별 비교 페이지',
    ...snapshot.brands.map(
      (b) => `- [${formatBrandLabel(b)}](${getAbsoluteUrl(`/brands/${b.id}/`, url)}): ${b.summary}`
    ),
    '',
    '## SKU별 상세 페이지',
    ...snapshot.comparisons.map((c) => {
      const link = getAbsoluteUrl(`/products/${c.product.slug}/`, url);
      if (!c.hasVerifiedPrices || !c.lowestCountry || c.lowestCountry.krwPrice === null) {
        return `- [${c.brand.name} ${c.product.nameKo} (${c.product.lookupCode})](${link}): [${c.product.categoryKo}] 가격 미확인 (공홈 링크 제공)`;
      }
      const krPart =
        c.krPriceKrw !== null && c.lowestCountry.discountPercent !== null
          ? `, 한국(${formatKrw(c.krPriceKrw)}) 대비 ${c.lowestCountry.discountPercent.toFixed(1)}% 차이`
          : '';
      const salePart =
        c.hasAnySale && c.maxSalePercent > 0 ? ` [SALE 최대 -${c.maxSalePercent.toFixed(0)}%]` : c.hasAnySale ? ' [SALE]' : '';
      return `- [${c.brand.name} ${c.product.nameKo} (${c.product.lookupCode})](${link}): [${c.product.categoryKo}]${salePart} 확인 최저가 ${c.lowestCountry.country.nameKo} ${c.lowestCountry.localFormatted} (약 ${formatKrw(c.lowestCountry.krwPrice)})${krPart}`;
    }),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
