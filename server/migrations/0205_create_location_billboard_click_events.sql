CREATE TABLE `location_billboard_click_events` (
  `id` bigint AUTO_INCREMENT NOT NULL,
  `campaign_id` int NOT NULL,
  `visitor_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `day_bucket` date NOT NULL,
  `occurred_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `location_billboard_click_events_id` PRIMARY KEY(`id`),
  CONSTRAINT `uq_lb_click_events_campaign_visitor_day` UNIQUE(`campaign_id`,`visitor_hash`,`day_bucket`),
  INDEX `idx_lb_click_events_campaign_day` (`campaign_id`,`day_bucket`),
  CONSTRAINT `fk_lb_click_events_campaign` FOREIGN KEY (`campaign_id`) REFERENCES `location_billboard_campaigns`(`id`) ON DELETE restrict ON UPDATE no action
);
