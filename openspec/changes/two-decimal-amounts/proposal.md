## Why

Amounts were shown inconsistently: some used `toLocaleString()` (up to three decimals, trailing zeros dropped), some dropped decimals on mobile, and the household review rounded to whole yuan. Sales platforms show profit, market value, and amounts with exactly two decimals.

## What Changes

- Add `lib/format.ts` `formatAmount` (two decimals, thousands separators).
- Use it for fund, direction, transaction, pending, planned purchase, chart tooltip, dashboard signal, strategy center, portfolio health, and household review amounts.
- Statistic cards show two decimals on mobile as on desktop; average cost price shows four decimals on both.

## Capabilities

### Modified Capabilities

- `amount-display`: Two-decimal amount display.

## Impact

- UI components only; no API or data changes.
