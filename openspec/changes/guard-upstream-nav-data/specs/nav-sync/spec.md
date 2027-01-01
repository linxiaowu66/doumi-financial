## MODIFIED Requirements

### Requirement: Validated latest NAV
The system SHALL write a fetched latest NAV only when it belongs to the requested fund and is not older than the stored NAV date.

#### Scenario: Response for another fund
- **WHEN** the latest-NAV response reports a fund code different from the requested code
- **THEN** the fund is reported as failed and its stored NAV is unchanged

#### Scenario: Older NAV date
- **WHEN** the fetched NAV date is earlier than the stored NAV date
- **THEN** the stored NAV and NAV history are unchanged

### Requirement: Consistent incremental history
The system SHALL continue incremental adjusted NAV history only when the fetched unit NAV on the anchor date matches the stored unit NAV.

#### Scenario: Upstream history disagrees with stored history
- **WHEN** the fetched unit NAV on the anchor date differs from the stored value
- **THEN** no rows are written for that fund and an error is reported

### Requirement: Annual target remaining days
The system SHALL count remaining days from the start of the current day to December 31.

#### Scenario: January 1
- **WHEN** the panel is viewed on January 1 of a non-leap year
- **THEN** it shows 364 remaining days
