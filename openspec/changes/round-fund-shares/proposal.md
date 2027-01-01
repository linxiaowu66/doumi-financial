## Why

Sales platforms confirm open-end fund shares with two decimals, but the app stored buy shares as (amount − fee) ÷ NAV with four decimals. Holdings drifted from the platform by a few thousandths of a share and the average cost price differed from the platform, and fully sold positions kept a residual of a few thousandths.

## What Changes

- Round fund shares to two decimals (half up) wherever they are produced: manual buy, sell and reinvested dividend entry, transaction create and update APIs, pending buy/sell confirmation (buy fee rounded to cents), and planned purchase execution. Stock directions are unchanged.
- Shared helper `lib/fund-shares.ts` with float-safe rounding.
- Existing data in a deployment is repaired with an untracked one-off script (not part of this change).

## Capabilities

### Modified Capabilities

- `fund-transactions`: Share precision for fund transactions.

## Impact

- Fund detail page submit, transactions APIs, pending batch confirmation, planned purchase execution.
