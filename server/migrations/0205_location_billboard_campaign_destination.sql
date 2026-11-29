ALTER TABLE `location_billboard_campaigns`
  ADD COLUMN `destination_kind` enum('external','internal') NOT NULL DEFAULT 'external',
  ADD COLUMN `destination_entity_type` enum('development','listing','agency_profile','agent_profile') NULL,
  ADD COLUMN `destination_entity_id` int NULL,
  ADD CONSTRAINT `chk_lb_campaigns_destination` CHECK ((`destination_kind` = 'external' AND `destination_entity_type` IS NULL AND `destination_entity_id` IS NULL) OR (`destination_kind` = 'internal' AND `destination_entity_type` IS NOT NULL AND `destination_entity_id` IS NOT NULL AND `cta_url` IS NULL));
