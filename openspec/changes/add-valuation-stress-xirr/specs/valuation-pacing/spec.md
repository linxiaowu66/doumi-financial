## ADDED Requirements

### Requirement: Index valuation data
The system MUST store daily index valuation readings (PE, PB, their historical percentiles, and the metric the provider recommends) from the configured provider, and record each sync in the data sync status.

#### Scenario: Daily sync
- **WHEN** the daily cron or the manual sync button runs
- **THEN** the latest valuation of every index from the provider is saved for its date, and a VALUATION sync run is recorded with the item count

### Requirement: Valuation-scaled regular buys
For a fund linked to a valuation index with fresh data, regular staged buys MUST be scaled by the valuation tier: ×1.5 below the low percentile, ×1 in between, and paused at or above the high percentile.

#### Scenario: Undervalued index
- **WHEN** a linked index sits at the 20th percentile with a low threshold of 30, and the normal staged buy would be 2,000
- **THEN** the suggested buy is 3,000 (still capped by budget and purchase limits) and the reason states the percentile and tier

#### Scenario: Overvalued index
- **WHEN** a linked index sits at the 75th percentile with a high threshold of 70
- **THEN** no regular buy is suggested and the signal is "估值偏高暂缓"

### Requirement: Staged sell at extreme valuation
When a linked index first enters the zone at or above the sell percentile, the system MUST suggest selling 20% of the fund's market value once per episode; a skipped or executed sell in the episode stops further reminders until the percentile leaves the zone.

#### Scenario: Fresh entry into the sell zone
- **WHEN** the percentile rises from 88 to 91 with a sell threshold of 90 and no sell was recorded in this episode
- **THEN** the signal is "估值高位减仓" with a SELL of 20% of market value

#### Scenario: Stale valuation
- **WHEN** the latest valuation of a linked index is older than 14 days
- **THEN** valuation does not change the signal and the reason says the data is stale

### Requirement: XIRR annualized return
Fund and direction annualized returns MUST be computed with XIRR over dated cash flows, and MUST NOT be annualized when money was invested for less than 90 days on average (weighted by amount).

#### Scenario: Late large purchase
- **WHEN** 1,000 was bought a year ago, 50,000 four months ago, and the holding is now worth 46,000
- **THEN** the annualized return reflects that most money was invested for four months, not a full year

### Requirement: Household stress test
The household review MUST let the user apply per-asset-class shocks to current household allocation and see the loss, the shocked allocation, and the amount needed to restore target weights compared with liquid cash.

#### Scenario: Equity crash
- **WHEN** equity is 400,000 of a 1,000,000 household and equity drops 30%
- **THEN** the loss is 120,000 (12%) and equity's share falls to about 31.8%
