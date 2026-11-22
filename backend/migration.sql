-- Run against the existing EcoDB schema; no DROP statements.
USE EcoDB;
ALTER TABLE emission_factors MODIFY COLUMN energy_source
 ENUM('city_gas','electricity','gasoline','diesel','heat','butane') NOT NULL;
