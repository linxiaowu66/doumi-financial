## 1. Entry

- [x] 1.1 Reinvest form: editable amount and shares, derived read-only NAV, remove NAV lookup
- [x] 1.2 Accept zero NAV for dividends in create and update APIs
- [x] 1.3 Prefill amount, ex-dividend date, and estimated shares when confirming a pending dividend

## 2. Detection

- [x] 2.1 Scan payment dates in the last 30 days using record-date holdings
- [x] 2.2 Skip dividends already recorded as transactions
- [x] 2.3 Propose ex-dividend date and estimated reinvest shares
- [x] 2.4 Mark deleted auto-detected pending dividends as ignored

## 3. Profit

- [x] 3.1 Stop double-counting reinvested dividends in the profit chart
- [x] 3.2 Use shares × price − fee for sell proceeds in fund stats

## 4. Verification

- [x] 4.1 Unit tests for detection amount, shares, and window
- [x] 4.2 TypeScript, lint, diff, code graph; browser check at 375px and desktop
