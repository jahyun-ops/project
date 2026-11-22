-- EcoDB 7-table reference schema for a NEW database only.
-- Existing tables are never dropped or altered. Review SHOW CREATE TABLE before applying.
CREATE DATABASE IF NOT EXISTS EcoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE EcoDB;

CREATE TABLE IF NOT EXISTS companies (
  company_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  external_company_id VARCHAR(100) NULL UNIQUE,
  company_name VARCHAR(255) NOT NULL,
  industry_code VARCHAR(50) NULL,
  station_id INT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS monthly_energy_usage (
  usage_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  usage_month DATE NOT NULL,
  city_gas DOUBLE NOT NULL,
  electricity DOUBLE NOT NULL,
  gasoline DOUBLE NOT NULL,
  diesel DOUBLE NOT NULL,
  heat DOUBLE NOT NULL,
  UNIQUE KEY uq_company_usage_month (company_id, usage_month),
  CONSTRAINT fk_usage_company FOREIGN KEY (company_id) REFERENCES companies(company_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS monthly_emissions (
  emission_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  emission_month DATE NOT NULL,
  emission_value DOUBLE NOT NULL,
  emission_unit VARCHAR(100) NULL,
  UNIQUE KEY uq_company_emission_month (company_id, emission_month),
  CONSTRAINT fk_emission_company FOREIGN KEY (company_id) REFERENCES companies(company_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS weather_monthly (
  station_id INT NOT NULL,
  weather_month DATE NOT NULL,
  station_name VARCHAR(100) NULL,
  avg_temp DOUBLE NULL,
  avg_max_temp DOUBLE NULL,
  avg_min_temp DOUBLE NULL,
  avg_humidity DOUBLE NULL,
  fetched_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (station_id, weather_month)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS emission_factors (
  factor_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  energy_source VARCHAR(30) NOT NULL,
  factor_year SMALLINT NOT NULL,
  factor_value DECIMAL(24,10) NOT NULL,
  input_unit VARCHAR(50) NOT NULL,
  output_unit VARCHAR(50) NOT NULL,
  reference_source TEXT NULL,
  UNIQUE KEY uq_factor (energy_source, factor_year, input_unit, output_unit)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS forecast_runs (
  run_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  base_month DATE NOT NULL,
  model_name VARCHAR(80) NOT NULL,
  model_version VARCHAR(80) NOT NULL,
  weather_method VARCHAR(150) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_run_company (company_id, run_id),
  CONSTRAINT fk_run_company FOREIGN KEY (company_id) REFERENCES companies(company_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS forecast_results (
  result_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_id BIGINT UNSIGNED NOT NULL,
  horizon TINYINT NOT NULL,
  target_month DATE NOT NULL,
  predicted_emission DOUBLE NOT NULL,
  UNIQUE KEY uq_run_horizon (run_id,horizon),
  CONSTRAINT fk_result_run FOREIGN KEY (run_id) REFERENCES forecast_runs(run_id) ON DELETE CASCADE
) ENGINE=InnoDB;
