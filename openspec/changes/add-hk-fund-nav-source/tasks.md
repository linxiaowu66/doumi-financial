## 1. Source

- [x] 1.1 Overseas fund NAV client with fund-code validation
- [x] 1.2 Fallback for latest NAV in cron, batch update, and manual fetch
- [x] 1.3 History source for adjusted sync, daily profit, and pending confirmation lookup

## 2. Guards

- [x] 2.1 Reject mismatched fund codes in the manual latest-NAV endpoint
- [x] 2.2 Count dividend holdings strictly before the record date

## 3. Verification

- [x] 3.1 Unit tests for the overseas client and record-date entitlement
- [x] 3.2 TypeScript, lint, diff; live check against stored history before a full sync of affected funds
