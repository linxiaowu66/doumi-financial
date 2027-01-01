## MODIFIED Requirements

### Requirement: Fund share precision
The system SHALL store fund transaction shares with two decimals, rounding half up; buy shares SHALL equal (amount − fee) ÷ NAV rounded to two decimals.

#### Scenario: Buy confirmation
- **WHEN** a fund buy of 3000 with fee 6 is confirmed at NAV 174.2376
- **THEN** the stored shares are 17.18

#### Scenario: Stock direction
- **WHEN** a transaction belongs to a stock direction
- **THEN** its shares are stored as entered
