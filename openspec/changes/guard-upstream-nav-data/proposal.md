## Why

The public NAV endpoints can return another fund's data or stale rows for a short period. The nightly job wrote those values without checks: many funds received the same latest NAV with an older NAV date, and one historical date was overwritten with the same unit NAV for every fund. Daily, monthly, and yearly profit and the annual target panel were then calculated from the bad values.

## What Changes

- Reject latest-NAV responses whose fund code differs from the requested code.
- Do not replace a stored latest NAV with one dated earlier than the stored NAV date.
- In incremental NAV history sync, skip a fund when the fetched unit NAV on the anchor date differs from the stored unit NAV.
- Count remaining days in the annual target panel from the start of today.
- Repair the affected deployment by rewriting the affected NAV rows from a second public source (checked against an unaffected anchor date), refreshing latest NAV, and recalculating the latest direction daily profit (one-off, not committed).

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `nav-sync`: Validate upstream NAV data before writing it.

## Impact

- Nightly cron and manual batch NAV update.
- Incremental adjusted NAV history sync.
- Dashboard annual target remaining days.
