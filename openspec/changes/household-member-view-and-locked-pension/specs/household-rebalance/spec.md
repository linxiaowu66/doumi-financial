## ADDED Requirements

### Requirement: Locked pension cash
Personal pension balances MUST count toward household assets and the cash-flow class, but MUST NOT count toward the emergency reserve or investable cash.

#### Scenario: Liquid cash below reserve
- **WHEN** cash-flow assets are 474,982 including 120,861 of personal pension and the emergency reserve is 360,000
- **THEN** the reserve is short by 5,879 and no rebalance buy is produced

### Requirement: Account-aware rebalance hints
Rebalance orders MUST name the member and investment direction holding the rebalance fund, and buy orders MUST name the member whose liquid cash is suggested as the source.

#### Scenario: Buy fixed income
- **WHEN** the fixed-income rebalance fund is in 张玉娟's direction and she holds most liquid cash
- **THEN** the order says to buy in 张玉娟's account using her cash

### Requirement: Visible rebalance blockers
When a class is outside the band but no order can be produced, the plan MUST show the blocking reason in its review item.

#### Scenario: Rebalance fund has no holding
- **WHEN** equity is overweight and the designated equity fund has no holding
- **THEN** the review item says the fund has no holding to sell
