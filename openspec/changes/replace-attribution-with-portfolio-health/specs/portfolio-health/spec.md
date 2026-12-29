## ADDED Requirements

### Requirement: Cash-flow based contribution
The portfolio health card MUST compute each fund's profit contribution as ending value plus sell proceeds and cash dividends, minus starting value and buy amounts, for the current year and since inception.

#### Scenario: Fund liquidated this year
- **WHEN** a fund held at the start of the year was fully sold during the year
- **THEN** its contribution equals sell proceeds plus cash dividends minus its value at the start of the year minus buys this year

#### Scenario: Missing starting NAV
- **WHEN** a fund held shares at the start of the year but has no NAV on or before the last day of the previous year
- **THEN** its yearly contribution is reported as unavailable instead of being guessed

### Requirement: Holdings-weighted risk from NAV history
Risk figures MUST be derived from dividend-adjusted NAV history of current holdings weighted by current market value, not from the direction's recorded value series.

#### Scenario: Long-only portfolio
- **WHEN** risk is computed for a direction holding only funds
- **THEN** the maximum drawdown is between 0% and 100%
