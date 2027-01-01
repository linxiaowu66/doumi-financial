## MODIFIED Requirements

### Requirement: Hong Kong mutual recognition fund NAV
The system SHALL read NAV history for funds whose code starts with 968 from the overseas fund source, and SHALL use that source for their latest NAV when the primary source fails or returns another fund.

#### Scenario: Primary source returns another fund
- **WHEN** the latest-NAV response for a 968 fund reports a different fund code
- **THEN** the latest NAV is taken from the overseas fund source

#### Scenario: Overseas source returns another fund
- **WHEN** any row from the overseas fund source has a different fund code
- **THEN** the whole response is rejected and nothing is written

### Requirement: Validated manual NAV fetch
The manual latest-NAV endpoint SHALL NOT return data whose fund code differs from the requested code.

#### Scenario: Mismatched response
- **WHEN** the upstream response reports another fund code
- **THEN** the endpoint returns an error instead of a NAV

### Requirement: Record-date entitlement
Dividend detection SHALL count holdings from transactions dated before the record date.

#### Scenario: Trades on the record date
- **WHEN** shares are bought and sold on the record date
- **THEN** the bought shares are excluded and the sold shares are still counted
