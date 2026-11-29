## ADDED Requirements

### Requirement: Refresh metadata before daily signals
The daily job MUST attempt each user's metadata refresh before building their signal snapshots and record the outcome per user.

#### Scenario: A source request fails
- **WHEN** a fund's source request fails during refresh
- **THEN** its previous timestamp is preserved, other funds are processed and the run records the failure

### Requirement: Surface the last metadata refresh
The strategy center MUST show the latest visible run per kind and allow the signed-in user to refresh their own funds.

#### Scenario: Manual refresh completes
- **WHEN** a user refreshes fund metadata
- **THEN** the card shows the recorded completion time, successful count and any failures
