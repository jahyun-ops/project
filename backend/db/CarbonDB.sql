CREATE DATABASE IF NOT EXISTS CarbonDB;
USE CarbonDB;
-- 1. 산업별 온실가스 배출 통계 테이블
CREATE TABLE Industry_Emission_Stats (
    stat_id INT AUTO_INCREMENT PRIMARY KEY COMMENT '산업별 배출 통계 고유 번호',
    target_year YEAR NOT NULL COMMENT '대상 연도',
    industry_code INT NOT NULL COMMENT '업종 코드',
    total_emission DOUBLE COMMENT '온실가스 배출량 합계',
    avg_emission DOUBLE COMMENT '온실가스 배출량 평균',
    std_emission DOUBLE COMMENT '온실가스 배출량 표준편차',
    business_count INT COMMENT '업종 사업장 수'
);

-- 2. 산업별 에너지원 사용량 통계 테이블
CREATE TABLE Industry_Energy_Usage (
    usage_stat_id INT AUTO_INCREMENT PRIMARY KEY COMMENT '산업별 에너지원 사용량 통계 고유번호',
    target_year YEAR NOT NULL COMMENT '대상 연도',
    industry_code INT NOT NULL COMMENT '업종 코드',
    energy_name VARCHAR(20) NOT NULL COMMENT '에너지원 명',
    total_usage DOUBLE COMMENT '사용량 합계',
    avg_usage DOUBLE COMMENT '사용량 평균',
    std_usage DOUBLE COMMENT '사용량 표준 편차',
    business_count INT COMMENT '업종 사업장 수'
);

-- 3. 탄소배출계수 테이블
CREATE TABLE Carbon_Factor (
    factor_id INT AUTO_INCREMENT PRIMARY KEY COMMENT '탄소배출계수 고유 번호',
    target_year YEAR NOT NULL COMMENT '대상 연도',
    energy_code VARCHAR(10) NOT NULL COMMENT '에너지원 코드',
    energy_name VARCHAR(20) NOT NULL COMMENT '에너지원 명',
    emission_factor DOUBLE NOT NULL COMMENT '탄소배출계수'
);

-- 4. 기업 정보 테이블
CREATE TABLE Company (
	company_id VARCHAR(20) NOT NULL PRIMARY KEY COMMENT '기업 아이디',
    industry_code INT NOT NULL COMMENT '업종 코드',
    company_name VARCHAR(20) NOT NULL COMMENT '기업 명'
    
);

-- 5. 기업 월별 에너지 사용량 테이블
CREATE TABLE Company_Usage (
    company_usage_id INT AUTO_INCREMENT PRIMARY KEY COMMENT '기업 사용량 고유 번호',
    company_id VARCHAR(20) NOT NULL COMMENT '기업 아이디',
    target_year YEAR NOT NULL COMMENT '연도',
    target_month INT NOT NULL COMMENT '월',
    month_sin FLOAT COMMENT '월 sine 변환값',
    month_cos FLOAT COMMENT '월 cosine 변환값',
    elec_usage DOUBLE DEFAULT 0 COMMENT '전력 사용량',
    gasline_usage DOUBLE DEFAULT 0 COMMENT '휘발유 사용량',
    diesel_usage DOUBLE DEFAULT 0 COMMENT '경유 사용량',
    butane_usage DOUBLE DEFAULT 0 COMMENT '부탄 사용량',
    gas_usage DOUBLE DEFAULT 0 COMMENT '도시가스 사용량',
    total_emission DOUBLE COMMENT '총 온실가스 배출량',
    -- 외래 키 설정: Company_Usage의 데이터가 삭제되면 관련 분석 결과도 자동 삭제
    CONSTRAINT fk_company FOREIGN KEY (company_id) 
    REFERENCES Company(company_id) ON DELETE CASCADE
);

-- 6. 분석 및 예측 결과 테이블
CREATE TABLE Analysis_Result (
    result_id INT AUTO_INCREMENT PRIMARY KEY COMMENT '결과 고유 번호',
    company_usage_id INT NOT NULL COMMENT '기업 월별 데이터 연결',
    target_month INT NOT NULL COMMENT '월',
    efficiency FLOAT COMMENT '에너지 효율 지수',
    is_anomaly BOOLEAN DEFAULT FALSE COMMENT '이상치 여부',
    top_feature_name VARCHAR(20) COMMENT '배출 기여도 1위',
    top_feature_importance FLOAT COMMENT '기여 비중',
    forecast_t1 FLOAT COMMENT '(t+1) 예상 배출량',
    forecast_t2 FLOAT COMMENT '(t+2) 예상 배출량',
    forecast_t3 FLOAT COMMENT '(t+3) 예상 배출량',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '분석 수행 시각',
    -- 외래 키 설정: Company_Usage의 데이터가 삭제되면 관련 분석 결과도 자동 삭제
    CONSTRAINT fk_company_usage FOREIGN KEY (company_usage_id) 
    REFERENCES Company_Usage(company_usage_id) ON DELETE CASCADE
);