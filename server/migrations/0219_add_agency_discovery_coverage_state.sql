ALTER TABLE `agencies`
  ADD COLUMN `discovery_coverage_state` ENUM('unconfigured','configured') NOT NULL DEFAULT 'unconfigured';
