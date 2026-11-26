ALTER TABLE `billable_accounts`
  MODIFY COLUMN `account_kind` enum('agent','agency','developer','advertiser') NOT NULL,
  ADD COLUMN `advertiser_id` int NULL AFTER `developer_organisation_id`,
  DROP CHECK `billable_accounts_exactly_one_owner`,
  ADD CONSTRAINT `fk_billable_accounts_advertiser` FOREIGN KEY (`advertiser_id`) REFERENCES `location_billboard_advertisers` (`id`) ON DELETE RESTRICT,
  ADD CONSTRAINT `uq_billable_accounts_advertiser` UNIQUE (`advertiser_id`),
  ADD CONSTRAINT `billable_accounts_exactly_one_owner` CHECK (
    (`account_kind` = 'agent' AND `user_id` IS NOT NULL AND `agency_id` IS NULL AND `developer_organisation_id` IS NULL AND `advertiser_id` IS NULL)
    OR (`account_kind` = 'agency' AND `user_id` IS NULL AND `agency_id` IS NOT NULL AND `developer_organisation_id` IS NULL AND `advertiser_id` IS NULL)
    OR (`account_kind` = 'developer' AND `user_id` IS NULL AND `agency_id` IS NULL AND `developer_organisation_id` IS NOT NULL AND `advertiser_id` IS NULL)
    OR (`account_kind` = 'advertiser' AND `user_id` IS NULL AND `agency_id` IS NULL AND `developer_organisation_id` IS NULL AND `advertiser_id` IS NOT NULL)
  );
