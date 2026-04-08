import pandas as pd
import numpy as np
from sqlalchemy import create_engine
from sklearn.ensemble import IsolationForest, RandomForestRegressor
from xgboost import XGBRegressor
from sklearn.preprocessing import StandardScaler

# 데이터베이스 연결 설정
# 형식: 'mysql+pymysql://user:password@host:port/CarbonDB'
engine = create_engine('mysql+pymysql://root:2003@localhost:3306/CarbonDB')

def run_total_analysis(company_id_str, industry_code, target_year):
    # 데이터 로드-Company_Usage
    df = pd.read_sql(f"SELECT * FROM Company_Usage WHERE company_id = '{company_id_str}' ORDER BY target_year, target_month", engine)
    
    if df.empty:
        print("분석할 데이터가 없습니다.")
        return

    # 분석용 변수 설정
    features = ['elec_usage', 'gasline_usage', 'diesel_usage', 'butane_usage', 'gas_usage']
    time_features = ['month_sin', 'month_cos']
    all_features = features + time_features

    # 결과 저장을 위한 데이터프레임 복사
    results_df = df[['company_id', 'target_month', 'total_emission']].copy()

    #-----[분석 1] 외부 데이터 비교 (Z-score)-----
    # 2022년까지만 있는 통계 데이터 대응 => DB 내 최신 연도 조회하여 사용
    max_stats_year = pd.read_sql(f"SELECT MAX(target_year) as yr FROM Industry_Emission_Stats WHERE industry_code = {industry_code}", engine).iloc[0, 0]
    stats_year = min(target_year, max_stats_year)
    
    stats = pd.read_sql(f"SELECT avg_emission, std_emission FROM Industry_Emission_Stats WHERE industry_code = {industry_code} AND target_year = {stats_year}", engine)
    
    avg_ind = stats['avg_emission'].values[0] / 12  # 연간 -> 월간 보정
    std_ind = stats['std_emission'].values[0] / np.sqrt(12)
    
    # Z-Score 및 효율 지수 계산
    df['z_score'] = (df['total_emission'] - avg_ind) / (std_ind + 1e-9) #1e-9: 엡실론
    df['efficiency'] = (1.0 + df['z_score']).round(2)

    #-----[분석 2] 계절성 기반 이상치 탐지 (Isolation Forest)-----
    iso_forest = IsolationForest(n_estimators=100, contamination=0.03, random_state=42)
    # 1은 정상, -1은 이상치 -> 이상치면 True로 변환
    df['is_anomaly'] = iso_forest.fit_predict(df[features + ['total_emission']])
    df['is_anomaly'] = df['is_anomaly'].map({1: 0, -1: 1})

    #-----[분석 3] 탄소 배출 기여도 분석 (Random Forest)-----
    rf_model = RandomForestRegressor(n_estimators=100, random_state=42)
    rf_model.fit(df[all_features], df['total_emission'])
    
    importances = rf_model.feature_importances_
    # 각 행마다 가장 높은 기여도를 가진 특성 매칭 (전역 중요도 기반 예시)
    top_idx = np.argmax(importances) # 모든 에너지원 중 기여도가 가장 높은 1개의 인덱스만 뽑아냄
    results_df['top_feature_name'] = all_features[top_idx]
    results_df['top_feature_importance'] = importances[top_idx]

    # # --- [분석 4] 미래 배출량 예측 (XGBoost) ---
    # 시계열 데이터 생성을 위해 과거 데이터(Lag) 생성 (t-1)
    df['target_t1'] = df['total_emission'].shift(-1) # 다음달 배출량 정답지
    
    # 학습 가능한 데이터만 추출 (마지막 행 제외)
    train_df = df.dropna(subset=['target_t1'])
    
    xgb_model = XGBRegressor(n_estimators=100, learning_rate=0.1, random_state=42)
    xgb_model.fit(train_df[all_features], train_df['target_t1'])
    
    # 향후 3개월 예측 (간이 구현: 현재 시점 기준으로 t+1, t+2, t+3 예측)
    # 실제 운영 시에는 Recursive 예측 루프가 필요합니다.
    preds_next = xgb_model.predict(df[all_features])
    results_df['forecast_t1'] = preds_next
    results_df['forecast_t2'] = preds_next * 1.02 # 임시 추세 반영 가중치
    results_df['forecast_t3'] = preds_next * 1.05

    # DB 저장 Analysis_Result 테이블에 적재
    final_output = results_df[[
        'company_id', 'target_month', 'efficiency', 'is_anomaly', 
        'top_feature_name', 'top_feature_importance', 
        'forecast_t1', 'forecast_t2', 'forecast_t3'
    ]]
    
    # 데이터 insert
    final_output.to_sql('Analysis_Result', engine, if_exists='append', index=False)
    print(f"분석 완료: {len(final_output)}건의 결과가 Analysis_Result에 저장되었습니다.")

if __name__ == "__main__":
    run_total_analysis()