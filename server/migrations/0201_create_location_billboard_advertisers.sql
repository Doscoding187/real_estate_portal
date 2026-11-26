CREATE TABLE `location_billboard_advertisers` (
  `id` int AUTO_INCREMENT NOT NULL,
  `business_name` varchar(255) NOT NULL,
  `category` enum('developer','agency','agent','property_services','finance','home_improvement','security','lifestyle_other') NOT NULL,
  `primary_user_id` int NOT NULL,
  `status` enum('pending_review','approved','suspended','rejected') NOT NULL DEFAULT 'pending_review',
  `status_reason` varchar(1000) NULL,
  `reviewed_by_user_id` int NULL,
  `reviewed_at` datetime NULL,
  `created_by_user_id` int NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `location_billboard_advertisers_id` PRIMARY KEY(`id`),
  INDEX `idx_location_billboard_advertisers_primary_user` (`primary_user_id`),
  INDEX `idx_location_billboard_advertisers_status` (`status`),
  CONSTRAINT `fk_lb_advertisers_primary_user` FOREIGN KEY (`primary_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action,
  CONSTRAINT `fk_lb_advertisers_reviewed_by` FOREIGN KEY (`reviewed_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action,
  CONSTRAINT `fk_lb_advertisers_created_by` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action
);
