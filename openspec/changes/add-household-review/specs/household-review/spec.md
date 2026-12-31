## ADDED Requirements

### Requirement: Multi-period money-weighted returns
The household review MUST report profit and a money-weighted return for each period, counting buys, sells and cash dividends inside the period only for the days they were invested.

#### Scenario: Money added mid-year
- **WHEN** a member starts the year with 100 of funds, adds 100 in July and ends the year at 210
- **THEN** the year's profit is 10 and the return is about 6.7%, not 5%

#### Scenario: Missing starting NAV
- **WHEN** a fund held shares before the period start but has no NAV on or before that day
- **THEN** it is excluded from that period and the number of excluded funds is shown

### Requirement: Household risk checklist
The household review MUST evaluate a fixed set of rules and give each a status of ok, info, warning or alert, with the figures behind it and a suggested action.

#### Scenario: Emergency reserve short
- **WHEN** liquid cash excluding personal pension is below the emergency reserve
- **THEN** the cash reserve check is an alert showing the shortfall

#### Scenario: Concentrated account
- **WHEN** a non-cash account holds more than 20% of household assets
- **THEN** the account concentration check is a warning naming that account
