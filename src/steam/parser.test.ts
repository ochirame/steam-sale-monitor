import { describe, expect, it } from 'vitest';
import { parseFeaturedCategories, parseSearchHtml } from './parser';

const cfg = { countryCode: 'id', language: 'indonesian', currency: 'IDR' };

describe('parseFeaturedCategories', () => {
  it('accepts only items with a valid IDR price', () => {
    const payload = {
      specials: {
        items: [
          {
            id: 10,
            name: 'Game A',
            currency: 'IDR',
            original_price: 'Rp 200.000',
            final_price: 'Rp 100.000',
            discount_percent: 50,
            large_image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/10/header.jpg',
          },
          { id: 11, name: 'Game B', currency: 'USD', original_price: '$20', final_price: '$10', discount_percent: 50 },
          { id: 12, name: 'Game C', currency: 'IDR', original_price: '-', final_price: '-', discount_percent: 50 },
        ],
      },
    };

    const games = parseFeaturedCategories(payload, cfg);
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({ appId: 10, normalPrice: 200_000, currentPrice: 100_000, discountPercent: 50 });
    expect(games[0].url).toBe('https://store.steampowered.com/app/10/?cc=id&l=indonesian');
  });

  it('returns an empty array for an unrecognized structure', () => {
    expect(parseFeaturedCategories(null, cfg)).toEqual([]);
    expect(parseFeaturedCategories({ specials: { items: 'invalid' } }, cfg)).toEqual([]);
  });
});

describe('parseSearchHtml', () => {
  it('parses discount rows from the Steam specials page', () => {
    const html = `
      <a href="https://store.steampowered.com/app/730/Game/?snr=1" data-ds-appid="730" class="search_result_row ds_collapse_flag">
        <div class="col search_capsule"><img src="https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/730/header.jpg"></div>
        <div class="responsive_search_name_combined">
          <div class="col search_name ellipsis"><span class="title">Game D</span></div>
          <div class="col search_discount"><span class="discount_pct">-50%</span></div>
          <div class="col search_price discounted responsive_secondrow">
            <span style="color: #4c6b22">Rp&nbsp;99.500</span><strike><i>Rp&nbsp;199.000</i></strike>
          </div>
        </div>
      </a>
      <a data-ds-appid="5,6" data-ds-bundleid="99" class="search_result_row">Bundle</a>
    `;

    const games = parseSearchHtml(html, cfg);
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({ appId: 730, name: 'Game D', discountPercent: 50, currentPrice: 99_500, normalPrice: 199_000 });
  });
});
