CREATE TABLE `agency_services` (
  `agency_id` INT NOT NULL,
  `service_key` ENUM('property_sales','rentals_and_letting','property_management','property_valuations','buyer_representation','landlord_representation') NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`agency_id`,`service_key`),
  KEY `idx_agency_services_key` (`service_key`),
  CONSTRAINT `fk_agency_services_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE
);
