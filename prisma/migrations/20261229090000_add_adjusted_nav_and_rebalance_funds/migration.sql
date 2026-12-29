ALTER TABLE `FundNetWorthHistory`
  ADD COLUMN `adjustedNetWorth` DECIMAL(18, 6) NULL;

ALTER TABLE `HouseholdAssetPolicy`
  ADD COLUMN `rebalanceFundsJson` TEXT NULL;
