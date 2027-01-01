-- 基金跟踪标的名称（来自基金详情页），以及估值指数关联来源（AUTO 自动匹配 / MANUAL 用户设置）
ALTER TABLE `Fund`
  ADD COLUMN `trackingIndexName` VARCHAR(80) NULL,
  ADD COLUMN `valuationIndexSource` VARCHAR(10) NULL;

-- 已有的关联都是用户手动设置的，保留不被自动匹配覆盖
UPDATE `Fund` SET `valuationIndexSource` = 'MANUAL' WHERE `valuationIndexCode` IS NOT NULL;
