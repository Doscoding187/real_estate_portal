CREATE TABLE `agency_service_areas` (
  `agency_id` INT NOT NULL,
  `canonical_place_id` VARCHAR(40) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`agency_id`,`canonical_place_id`),
  KEY `idx_agency_service_areas_place` (`canonical_place_id`),
  CONSTRAINT `fk_agency_service_areas_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_agency_service_areas_place` FOREIGN KEY (`canonical_place_id`) REFERENCES `place` (`place_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
);
