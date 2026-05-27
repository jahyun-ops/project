# train_and_save.py
import joblib
import os
import pandas as pd
import numpy as np
import holidays
from datetime import date
import mysql.connector
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.ensemble import RandomForestRegressor, VotingRegressor
from xgboost import XGBRegressor
from lightgbm import LGBMRegressor
from sklearn.svm import SVR

# ==========================================
# 0. DB 접속 설정 및 상수 정의
# ==========================================
db_config = {
    'host': 'localhost',
    'user': 'root',
    'password': '2003',
    'database': 'EcoDB'
}

MODEL_PATH = "./models/ensemble_model.pkl"

kr_holidays = holidays.KR(years=range(2020, 2027))
for yr in range(2020, 2027):
    kr_holidays.append({date(yr, 5, 1): "Labour Day"})


def get_calendar_features(year, month):
    start_date = date(year, month, 1)
    end_date = (pd.to_datetime(start_date) + pd.offsets.MonthEnd(1)).date()
    days_in_month = pd.date_range(start_date, end_date)
    total_off_days = sum(1 for d in days_in_month if d.weekday() >= 5 or d in kr_holidays)
    is_major_holiday = 1 if any(
        kr_holidays.get(d) and any(
            key in kr_holidays.get(d) for key in ['Lunar New Year', 'Chuseok']
        ) for d in days_in_month
    ) else 0
    return total_off_days, is_major_holiday


# ==========================================
# 1. DB 데이터 로드
# ==========================================
def load_training_data_from_db():
    conn = mysql.connector.connect(**db_config)
    query_usage = """
    SELECT 
        target_year AS `년`, target_month AS `월`,
        elec_usage AS `전력`, gasline_usage AS `휘발유`, diesel_usage AS `경유`,
        butane_usage AS `부탄`, gas_usage AS `도시가스`,
        total_emission AS `총 온실가스 배출량`
    FROM company_usage;
    """
    df = pd.read_sql(query_usage, conn)

    query_weather = """
    SELECT 
        target_year AS `년`, target_month AS `월`,
        avg_temp AS `평균기온`, avg_max_temp AS `최고기온평균`,
        avg_min_temp AS `최저기온평균`, avg_humidity AS `평균상대습도`
    FROM Weather_Data
    WHERE station_id = '133';
    """
    weather_df = pd.read_sql(query_weather, conn)
    conn.close()

    df = pd.merge(df, weather_df, on=['년', '월'], how='left')
    df['elec_gas_ratio'] = df['전력'] / (df['도시가스'] + 1e-9)

    fill_cols = ['평균기온', '최고기온평균', '최저기온평균', '평균상대습도']
    for col in fill_cols:
        df[col] = df[col].fillna(df[col].mean())

    calendar_res = [get_calendar_features(int(y), int(m)) for y, m in zip(df['년'], df['월'])]
    df['비조업일수'] = [res[0] for res in calendar_res]
    df['명절유무']   = [res[1] for res in calendar_res]

    return df


# ==========================================
# 2. 모델 학습
# ==========================================
def train_ensemble_model(df):
    features = ['년', '월', 'elec_gas_ratio', '전력', '휘발유', '경유', '부탄', '도시가스',
                '평균기온', '최고기온평균', '최저기온평균', '평균상대습도', '비조업일수', '명절유무']
    X = df[features]
    y = df['총 온실가스 배출량']

    rf   = RandomForestRegressor(max_depth=7, n_estimators=100, random_state=42)
    xgb  = XGBRegressor(n_estimators=500, learning_rate=0.1, max_depth=3,
                        colsample_bytree=1.0, subsample=1.0, random_state=42,
                        objective='reg:squarederror')
    lgbm = LGBMRegressor(n_estimators=300, learning_rate=0.1, num_leaves=15,
                         max_depth=3, min_child_samples=10, random_state=42, verbose=-1)
    svr  = make_pipeline(StandardScaler(), SVR(kernel='rbf', C=100, epsilon=0.1, gamma='scale'))

    weight_model = VotingRegressor(
        estimators=[('rf', rf), ('xgb', xgb), ('lgbm', lgbm), ('svr', svr)],
        weights=[4, 1, 1, 4]
    )
    weight_model.fit(X, y)
    return weight_model, X.mean()


# ==========================================
# 3. 미래 6개월 예측  ← future_df 함께 반환하도록 수정
# ==========================================
def predict_next_6_months(model, last_df, feature_defaults, company_id="COMPANY_01"):
    last_row = last_df.sort_values(by=['년', '월']).iloc[-1]

    conn = mysql.connector.connect(**db_config)
    query_future_weather = """
    SELECT 
        target_month AS `월`,
        AVG(avg_temp)     AS `평균기온`,
        AVG(avg_max_temp) AS `최고기온평균`,
        AVG(avg_min_temp) AS `최저기온평균`,
        AVG(avg_humidity) AS `평균상대습도`
    FROM Weather_Data
    WHERE station_id = '133'
    GROUP BY target_month;
    """
    monthly_weather = pd.read_sql(query_future_weather, conn)
    conn.close()

    current_yr = int(last_row['년'])
    current_mh = int(last_row['월'])
    future_rows = []

    for _ in range(1, 7):
        current_mh += 1
        if current_mh > 12:
            current_mh = 1
            current_yr += 1

        off_days, is_holiday = get_calendar_features(current_yr, current_mh)
        w_info = monthly_weather[monthly_weather['월'] == current_mh].iloc[0]

        future_rows.append({
            'company_id':    company_id,
            '년':            current_yr,
            '월':            current_mh,
            'elec_gas_ratio': last_row['elec_gas_ratio'],
            '전력':          last_row['전력'],
            '휘발유':        last_row['휘발유'],
            '경유':          last_row['경유'],
            '부탄':          last_row['부탄'],
            '도시가스':      last_row['도시가스'],
            '평균기온':      w_info['평균기온'],
            '최고기온평균':  w_info['최고기온평균'],
            '최저기온평균':  w_info['최저기온평균'],
            '평균상대습도':  w_info['평균상대습도'],
            '비조업일수':    off_days,
            '명절유무':      is_holiday,
        })

    future_df = pd.DataFrame(future_rows)
    features = ['년', '월', 'elec_gas_ratio', '전력', '휘발유', '경유', '부탄', '도시가스',
                '평균기온', '최고기온평균', '최저기온평균', '평균상대습도', '비조업일수', '명절유무']

    future_df['pred_emission'] = model.predict(future_df[features])

    # pred_df: DB 저장용 — future_df의 컬럼을 그대로 활용해 input_* 값 포함
    pred_df = future_df[[
        'company_id', '년', '월', 'pred_emission',
        '전력', '도시가스', '평균기온', '비조업일수', '명절유무'
    ]].rename(columns={
        '전력':     'input_elec',
        '도시가스': 'input_gas',
        '평균기온': 'input_avg_temp',
        '비조업일수': 'off_days',
        '명절유무':   'is_holiday',
    })

    return pred_df, future_df   # ← 두 값 반환


# ==========================================
# 4. DB 저장
# ==========================================
def save_predictions_to_db(pred_df, model_version="v1.0"):
    if pred_df.empty:
        return
    try:
        conn   = mysql.connector.connect(**db_config)
        cursor = conn.cursor()

        insert_query = """
        INSERT INTO prediction_result
            (company_id, predict_year, predict_month, pred_emission,
             input_elec, input_gas, input_avg_temp, off_days, is_holiday, model_version)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE
            pred_emission  = VALUES(pred_emission),
            input_elec     = VALUES(input_elec),
            input_gas      = VALUES(input_gas),
            input_avg_temp = VALUES(input_avg_temp),
            model_version  = VALUES(model_version),
            created_at     = NOW();
        """

        data_to_db = [
            (
                str(row['company_id']),
                int(row['년']),
                int(row['월']),
                float(row['pred_emission']),
                float(row['input_elec']),
                float(row['input_gas']),
                float(row['input_avg_temp']),
                int(row['off_days']),
                int(row['is_holiday']),
                model_version,
            )
            for _, row in pred_df.iterrows()
        ]

        cursor.executemany(insert_query, data_to_db)
        conn.commit()
        print(f"[성공] {len(data_to_db)}건 prediction_result 저장 완료")

    except Exception as e:
        print(f"DB 저장 오류: {e}")
    finally:
        if 'conn' in locals() and conn.is_connected():
            cursor.close()
            conn.close()


# ==========================================
# 5. 모델 파일 저장
# ==========================================
def save_model(model, feature_defaults):
    os.makedirs("./models", exist_ok=True)
    joblib.dump({
        'model':            model,
        'feature_defaults': feature_defaults,
        'features': ['년', '월', 'elec_gas_ratio', '전력', '휘발유', '경유', '부탄',
                     '도시가스', '평균기온', '최고기온평균', '최저기온평균',
                     '평균상대습도', '비조업일수', '명절유무']
    }, MODEL_PATH)
    print(f"[저장 완료] {MODEL_PATH}")


# ==========================================
# 메인 실행
# ==========================================
if __name__ == "__main__":
    print("1. DB 데이터 로드 중...")
    training_data = load_training_data_from_db()

    print("2. 앙상블 모델 학습 중...")
    trained_model, feature_defaults = train_ensemble_model(training_data)

    print("3. 모델 파일 저장 중...")
    save_model(trained_model, feature_defaults)

    print("4. 예측 실행 중...")
    pred_df, future_df = predict_next_6_months(    # ← 두 값 언팩
        trained_model, training_data, feature_defaults
    )
    print(pred_df)

    print("5. DB 저장 중...")
    save_predictions_to_db(pred_df)