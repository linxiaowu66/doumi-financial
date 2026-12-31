## ADDED Requirements

### Requirement: Trading day calendar
The system MUST treat a date as a trading day only when it is a weekday and is not marked as a holiday, using the Beijing calendar date regardless of server time zone.

#### Scenario: Weekend make-up workday
- **WHEN** a Saturday is an official make-up workday
- **THEN** it is still not a trading day

#### Scenario: Server in UTC
- **WHEN** the server runs in UTC and 2026-10-01 is marked as a holiday
- **THEN** 2026-10-01 is not a trading day

### Requirement: Calendar edits only on date clicks
The holiday calendar MUST change a date's marking only when the user clicks that date, not when switching month or year.

#### Scenario: Switching month
- **WHEN** the user switches the calendar from September to October
- **THEN** no holiday record is created or removed
