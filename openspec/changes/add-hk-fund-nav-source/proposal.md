## Why

Mainland–Hong Kong mutual recognition funds (codes starting with 968) depend on the East Money mobile API. Its history endpoint has no usable data for these funds and no fund code to validate, and its latest-NAV endpoint can return another fund's data. When it misbehaves these funds get wrong or stale NAVs, and the manual "fetch latest" endpoint wrote a wrong NAV because it had no fund-code check.

## What Changes

- Add a NAV source for 968 funds from the public overseas fund site; every row carries the fund code and a batch with any other code is rejected.
- Latest NAV (cron, batch update, manual fetch): use it as a fallback for 968 funds when the mobile API fails or returns another fund.
- NAV history (adjusted history sync, daily profit history, pending confirmation NAV lookup): use it as the only source for 968 funds.
- The manual latest-NAV endpoint rejects responses for another fund code.
- Dividend detection counts holdings strictly before the record date (buys on the record date are not entitled; sells on the record date still are).

## Capabilities

### Modified Capabilities

- `nav-sync`: Hong Kong mutual recognition fund NAV source and fund-code validation for manual fetch.

## Impact

- New `lib/hk-fund-nav.ts`; callers in cron, batch update, fund price API, `lib/fund-price.ts`, `lib/fund-nav-history.ts`, `lib/direction-daily-profit.ts`.
- `lib/fund-dividend.ts` record-date holdings.
