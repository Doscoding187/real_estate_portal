CREATE TABLE `agency_specialisations` (
  `agency_id` INT NOT NULL,
  `specialisation_key` ENUM('residential_property','apartments_and_sectional_title','luxury_property','affordable_housing','commercial_property','industrial_property','new_developments','land_and_plots','student_accommodation','investment_property') NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`agency_id`,`specialisation_key`),
  KEY `idx_agency_specialisations_key` (`specialisation_key`),
  CONSTRAINT `fk_agency_specialisations_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE
);
