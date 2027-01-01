## MODIFIED Requirements

### Requirement: Annual coverage display
The annual policy card MUST prefer an active term covering today and expose all recorded terms for inspection.

#### Scenario: A future renewal was entered in advance
- **WHEN** the current and next terms both exist
- **THEN** the current term is shown on the card and the future term can be inspected separately

### Requirement: Annual premium reporting
Annual policies MUST contribute their premium once, in their start year, once their coverage begins.

#### Scenario: December 2026 report
- **WHEN** recorded terms start in November 2026 and November 2027
- **THEN** only the first term contributes to the report as of December 2026
