ALTER TABLE `HouseholdAssetPolicy`
  ADD COLUMN `valuationLowPercentile` DECIMAL(5, 2) NOT NULL DEFAULT 30.00,
  ADD COLUMN `valuationHighPercentile` DECIMAL(5, 2) NOT NULL DEFAULT 70.00,
  ADD COLUMN `valuationSellPercentile` DECIMAL(5, 2) NOT NULL DEFAULT 90.00;

ALTER TABLE `Fund`
  ADD COLUMN `valuationIndexCode` VARCHAR(40) NULL;

CREATE TABLE `IndexValuation` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `provider` VARCHAR(20) NOT NULL,
  `indexCode` VARCHAR(40) NOT NULL,
  `name` VARCHAR(60) NOT NULL,
  `date` VARCHAR(10) NOT NULL,
  `metric` VARCHAR(4) NOT NULL,
  `pe` DECIMAL(12, 4) NULL,
  `pb` DECIMAL(12, 4) NULL,
  `pePercentile` DECIMAL(7, 4) NULL,
  `pbPercentile` DECIMAL(7, 4) NULL,
  `providerTier` VARCHAR(10) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,

  UNIQUE INDEX `IndexValuation_provider_indexCode_date_key`(`provider`, `indexCode`, `date`),
  INDEX `IndexValuation_indexCode_date_idx`(`indexCode`, `date`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
