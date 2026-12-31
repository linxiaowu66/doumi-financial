## ADDED Requirements

### Requirement: Stop loss only on a fresh crossing
The signal engine MUST raise a stop-loss sell only within 20 NAV points after a position first falls more than 15% below its average cost, and MUST NOT repeat it during the same crossing once the position was sold or the signal was skipped.

#### Scenario: Position already far below the stop line
- **WHEN** a trend position fell below the stop line more than 20 NAV points ago
- **THEN** no stop-loss sell is produced

#### Scenario: User keeps the position
- **WHEN** the user skips a stop-loss or trend-exit sell
- **THEN** the same position gets no further sell of that kind until the condition clears and triggers again

### Requirement: Satellite cap
The signal engine MUST block buys of TREND funds when TREND market value exceeds the household satellite cap.

#### Scenario: Over the cap
- **WHEN** TREND funds are 10% of household assets and the cap is 8%
- **THEN** TREND buy signals are suppressed and the plan explains why

### Requirement: Rebalance hysteresis
Household rebalancing MUST start when a class deviates more than the band and continue in later tranches until it is within 2 percentage points of target.

#### Scenario: Inside the band but not yet near target
- **WHEN** a class was being rebalanced and is now 3 points below target with a 5-point band
- **THEN** the next tranche is still generated



### Requirement: Cumulative profit
Cumulative profit MUST equal holding profit plus realised sell profit plus cash dividends; reinvested dividends are already part of market value and MUST NOT be added again.

#### Scenario: Reinvested dividend
- **WHEN** a fund pays a 50 yuan dividend that is reinvested
- **THEN** cumulative profit does not increase by an extra 50 yuan
