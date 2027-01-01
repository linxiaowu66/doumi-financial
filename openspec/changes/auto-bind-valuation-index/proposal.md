## Why

Every fund has to be linked to its valuation index by hand. Index funds already publish their tracking index on the public fund detail page, so most links can be derived automatically; only funds without a tracking index, or whose index has no valuation data, need a manual decision.

## What Changes

- Fund metadata sync parses the tracking index name (跟踪标的) from the fund detail page and stores it on the fund.
- Match the tracking index to a synced valuation index by normalized name: exact name, name without the "指数" suffix and price-index markers, a short alias list for official names that the valuation source abbreviates, and a leading index-provider prefix removed from the tracking name. No substring matching, so "恒生港股通红利低波动" never matches "红利低波".
- Record whether a fund's link is automatic or manual. Metadata sync (manual trigger and nightly job) fills or refreshes automatic links and never changes manual ones. Existing links are kept as manual.
- Editing a fund: changing or clearing the index makes it manual; a "恢复自动匹配" action returns it to automatic and matches immediately. The fund form shows the tracking index and whether the link is automatic.
- Metadata sync reports how many funds were linked automatically and which tracking indexes have no valuation data.

## Capabilities

### Modified Capabilities

- `index-valuation`: Automatic fund-to-index linking.

## Impact

- Migration: `Fund.trackingIndexName`, `Fund.valuationIndexSource`; existing non-null links marked `MANUAL`.
- `lib/fund-metadata.ts`, `lib/sync-fund-metadata.ts`, `lib/index-valuation.ts`, fund create/update APIs, fund form.
