## Why

Reinvested fund dividends are recorded wrongly and can be missed entirely:

- The reinvest form fetches a NAV for the entered date and recomputes the amount as shares × NAV on every change. The requests are not cancelled, so a stale response can overwrite the amount (for example shares "7" × NAV), and the stored amount can never be edited directly.
- Editing a cash dividend always fails because the update API requires a positive NAV while the client sends 0.
- Automatic detection only looks at dividends paid yesterday. A failed request (e.g. rate limiting) means that dividend is never detected, and a deleted pending row is never recreated.
- Detection proposes the payment date and discards the computed amount when a reinvest is confirmed, although reinvested shares are converted at the ex-dividend NAV.
- The direction profit chart adds the reinvested amount to profit although the shares are already in market value, and the fund stats API computes sell profit from the stored amount while every other site uses shares × price − fee.

## What Changes

- Reinvest form: the user enters the dividend amount and the credited shares; the conversion NAV is derived as amount ÷ shares and shown read-only. No NAV lookup.
- Transaction create and update accept a zero NAV for any dividend.
- Detection scans payment dates in the last 30 days, uses holdings on the record date, skips dividends that already have a recorded dividend transaction, proposes the ex-dividend date, amount, and estimated shares (amount ÷ ex-dividend NAV from stored history).
- Deleting an auto-detected pending dividend marks it ignored so it is not recreated.
- Profit chart no longer double-counts reinvested dividends; fund stats sell profit uses shares × price − fee.

## Capabilities

### Modified Capabilities

- `fund-dividends`: Dividend entry, detection, and dividend effects on profit.

## Impact

- Fund detail page and transaction modal.
- Transaction create/update APIs, pending transaction delete API.
- `lib/fund-dividend.ts`, profit chart and fund stats APIs.
- No schema migration; `PendingTransaction.applyShares` now also holds estimated reinvest shares and `applyDate` holds the ex-dividend date for detected dividends.
