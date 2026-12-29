## ADDED Requirements

### Requirement: Symmetric trend exits
The signal engine MUST produce a SELL for a held TREND position when its trend break is confirmed, regardless of profit, once per break episode.

#### Scenario: Losing position with confirmed trend break
- **WHEN** a TREND position is at a loss below 15% of cost and its trend break is confirmed
- **THEN** the engine recommends selling 50% of market value as "趋势止损"
- **AND** no further trend-break sell is produced until a new break episode starts

#### Scenario: Stop loss
- **WHEN** a TREND position is at least 15% below cost and below its 20-day average
- **THEN** the engine recommends selling 50% of market value as "止损减仓", at most once per 14 days

### Requirement: Household rebalance orders
The signal engine MUST turn a household allocation deviation outside the rebalance band into an order on the designated rebalance fund of that asset class.

#### Scenario: Underweight class with investable cash
- **WHEN** a class is below target by more than the band, a rebalance fund is designated, the emergency cash amount is set, and the fund has not been bought in 30 days
- **THEN** the engine recommends buying 25% of the market-value gap, capped by cash above the emergency reserve

#### Scenario: Emergency cash not set
- **WHEN** the emergency cash amount is 0
- **THEN** no rebalance buy is produced and the plan shows a guardrail

### Requirement: Adjusted NAV history
Signals and backtests MUST use dividend-adjusted NAV returns, while valuation uses unit NAV.

#### Scenario: Dividend day
- **WHEN** unit NAV drops because of a dividend
- **THEN** the adjusted series follows the reported daily growth rate instead of the unit NAV drop
