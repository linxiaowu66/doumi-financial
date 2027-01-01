## 1. Guards

- [x] 1.1 Check fund code and NAV date before writing latest NAV (cron and batch update)
- [x] 1.2 Check anchor unit NAV before incremental history sync
- [x] 1.3 Count annual target remaining days from the start of today

## 2. Data repair

- [x] 2.1 Rewrite affected NAV history rows from a second source after checking an unaffected anchor date
- [x] 2.2 Refresh latest NAV and recalculate the latest direction daily profit
- [x] 2.3 Verify stored NAV and dashboard totals

## 3. Verification

- [x] 3.1 Run TypeScript, targeted lint, diff, OpenSpec, and code graph checks
