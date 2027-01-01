## MODIFIED Requirements

### Requirement: Automatic valuation index link
The system SHALL link a fund to the valuation index that matches its published tracking index, unless the user has set the link manually.

#### Scenario: Index fund with a matching valuation index
- **WHEN** metadata sync finds tracking index "沪深300指数" and the valuation index "沪深300" exists
- **THEN** the fund is linked to it and marked automatic

#### Scenario: Tracking index without valuation data
- **WHEN** the tracking index has no matching valuation index
- **THEN** the fund stays unlinked and the sync result lists the tracking index

#### Scenario: Similar but different index names
- **WHEN** the tracking index is "恒生港股通红利低波动指数" and only "红利低波" exists
- **THEN** the fund is not linked

#### Scenario: Manual link
- **WHEN** the user has chosen or cleared the index for a fund
- **THEN** metadata sync does not change it until the user restores automatic matching
