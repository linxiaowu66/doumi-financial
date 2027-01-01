## MODIFIED Requirements

### Requirement: Reinvested dividend entry
The system SHALL record a reinvested dividend from the entered amount and credited shares, and derive its NAV as amount divided by shares.

#### Scenario: Editing a reinvested dividend
- **WHEN** the user changes the amount or shares of a reinvested dividend and saves
- **THEN** the stored amount and shares equal the entered values and the NAV equals amount ÷ shares

#### Scenario: Editing a cash dividend
- **WHEN** the user edits a cash dividend
- **THEN** the update succeeds with a NAV of 0

### Requirement: Dividend detection
The system SHALL detect dividends whose payment date falls in the last 30 days for funds that held shares on the record date, unless a dividend transaction already exists between the record date and seven days after the payment date.

#### Scenario: Missed night
- **WHEN** detection failed on the night after a payment date
- **THEN** a later run within 30 days creates the pending dividend

#### Scenario: Proposed values
- **WHEN** a pending dividend is created
- **THEN** it proposes the ex-dividend date, amount = record-date holdings × dividend per share, and for reinvestment shares = amount ÷ ex-dividend NAV when that NAV is stored

#### Scenario: Ignored pending dividend
- **WHEN** the user deletes an auto-detected pending dividend
- **THEN** it is marked ignored and later runs do not recreate it

### Requirement: Dividend effect on profit
The system SHALL count reinvested dividend shares in market value at zero cost and SHALL NOT add the reinvested amount to profit.

#### Scenario: Profit chart
- **WHEN** the direction profit chart includes a reinvested dividend
- **THEN** cumulative profit changes only through the added shares' market value
