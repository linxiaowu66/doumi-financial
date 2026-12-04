## ADDED Requirements

### Requirement: Use completed buys when generating a new tranche
The signal engine MUST consider positive partial and completed BUY executions and confirmed BUY transactions, and suppress new buys for positions with a waiting BUY application.

#### Scenario: Persistent trigger
- **WHEN** a position has already been bought during the current continuous trend or drawdown signal
- **THEN** the same signal does not produce another buy until the condition clears and triggers again

#### Scenario: Buy with a daily limit
- **WHEN** a limited fund qualifies for a tranche
- **THEN** its recommended amount does not exceed its known daily purchase limit
