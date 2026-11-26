CREATE TABLE `location_billboard_slots` (
  `canonical_place_id` varchar(40) NOT NULL,
  `status` enum('enabled','disabled') NOT NULL DEFAULT 'disabled',
  `created_by_user_id` int NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `location_billboard_slots_canonical_place_id` PRIMARY KEY(`canonical_place_id`),
  CONSTRAINT `fk_lb_slots_place` FOREIGN KEY (`canonical_place_id`) REFERENCES `place`(`place_id`) ON DELETE restrict ON UPDATE restrict,
  CONSTRAINT `fk_lb_slots_created_by` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action
);
