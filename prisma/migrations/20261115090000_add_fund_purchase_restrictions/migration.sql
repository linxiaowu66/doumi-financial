ALTER TABLE `Fund`
  ADD COLUMN `purchaseStatus` VARCHAR(191) NULL,
  ADD COLUMN `purchaseLimit` DECIMAL(15, 2) NULL,
  ADD COLUMN `purchaseLimitAsOf` DATETIME(3) NULL,
  ADD COLUMN `purchaseLimitSource` VARCHAR(191) NULL;
