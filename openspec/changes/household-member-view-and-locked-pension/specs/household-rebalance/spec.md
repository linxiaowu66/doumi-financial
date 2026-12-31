## ADDED Requirements

### Requirement: Locked pension cash
Personal pension balances MUST count toward household assets and the cash-flow class, but MUST NOT count toward the emergency reserve or investable cash.

#### Scenario: Liquid cash below reserve
- **WHEN** cash-flow assets are 250,000 including 64,000 of personal pension and the emergency reserve is 190,000
- **THEN** the reserve is short by 4,000 and no rebalance buy is produced

### Requirement: Account-aware rebalance hints
Rebalance orders MUST name the member and investment direction holding the rebalance fund, and buy orders MUST name the member whose liquid cash is suggested as the source.

#### Scenario: Buy fixed income
- **WHEN** the fixed-income rebalance fund is in member A's direction and member A holds most liquid cash
- **THEN** the order says to buy in member A's account using member A's cash

### Requirement: Visible rebalance blockers
When a class is outside the band but no order can be produced, the plan MUST show the blocking reason in its review item.

#### Scenario: Rebalance fund has no holding
- **WHEN** equity is overweight and the designated equity fund has no holding
- **THEN** the review item says the fund has no holding to sell
