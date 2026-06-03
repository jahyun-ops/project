# predict.py
import pandas as pd
import numpy as np
import holidays
from datetime import date
import mysql.connector

DB_CONFIG = {
    'host': 'localhost',
    'user': 'root',
    'password': '2003',
    'database': 'EcoDB'
}

# ==========================================
# 1. 공휴일 정의
kr_holidays = holidays.KR(years=range(2020, 2027))
for yr in range(2020, 2027):
    kr_holidays.append({date(yr, 5, 1): "Labour Day"})


def get_calendar_features(year, month):
    start_date = date(year, month, 1)
    end_date = (pd.to_datetime(start_date) + pd.offsets.MonthEnd(1)).date()
    days_in_month = pd.date_range(start_date, end_date)
    total_off_days = sum(
        1 for d in days_in_month if d.weekday() >= 5 or d in kr_holidays
    )
    is_major_holiday = 1 if any(
        kr_holidays.get(d) and any(
            key in kr_holidays.get(d) for key in ['Lunar New Year', 'Chuseok']
        ) for d in days_in_month
    ) else 0
    return total_off_days, is_major_holiday

def get_station_id_for_company(company_id: str, conn) -> str:
    """
    기업의 region → Weather_Station JOIN으로 station_id 조회.
    매핑 없을 경우 기본값 '108'(서울) 반환.
    """
    query = """
    SELECT ws.station_id
    FROM Company c
    JOIN Weather_Station ws ON ws.region = c.region
    WHERE c.company_id = %s
    LIMIT 1
    """
    cursor = conn.cursor()
    cursor.execute(query, (company_id,))
    row = cursor.fetchone()
    cursor.close()
    return row[0] if row else '108'

# ==========================================
# 2. DB 데이터 로드
def load_training_data_from_db():
    conn = mysql.connector.connect(**DB_CONFIG)
    query = """
    SELECT
        cu.target_year   AS `년`,
        cu.target_month  AS `월`,
        cu.elec_usage    AS `전력`,
        cu.gasline_usage AS `휘발유`,
        cu.diesel_usage  AS `경유`,
        cu.butane_usage  AS `부탄`,
        cu.gas_usage     AS `도시가스`,
        cu.total_emission AS `총 온실가스 배출량`,
        wd.avg_temp      AS `평균기온`,
        wd.avg_max_temp  AS `최고기온평균`,
        wd.avg_min_temp  AS `최저기온평균`,
        wd.avg_humidity  AS `평균상대습도`
    FROM Company_Usage cu
    JOIN Company c ON c.company_id = cu.company_id
    JOIN Weather_Station ws ON ws.region = c.region
    LEFT JOIN Weather_Data wd
        ON wd.station_id  = ws.station_id
       AND wd.target_year  = cu.target_year
       AND wd.target_month = cu.target_month
    """
    df = pd.read_sql(query, conn)
    conn.close()

    # 파생 변수 생성
    df['elec_gas_ratio'] = df['전력'] / (df['도시가스'] + 1e-9)

    # 기상 결측치 처리
    for col in ['평균기온', '최고기온평균', '최저기온평균', '평균상대습도']:
        df[col] = df[col].fillna(df[col].mean())

    # 달력 피처 추가
    calendar_res = [
        get_calendar_features(int(y), int(m))
        for y, m in zip(df['년'], df['월'])
    ]
    df['비조업일수'] = [r[0] for r in calendar_res]
    df['명절유무']   = [r[1] for r in calendar_res]

    return df

# ==========================================
# 3. 미래 6개월 예측  ← future_df 함께 반환하도록 수정
def predict_next_6_months(model, last_df, feature_defaults, company_id="COMPANY_01"):
    last_row = last_df.sort_values(by=['년', '월']).iloc[-1]

    conn = mysql.connector.connect(**DB_CONFIG)
    
    # 기업 region 기반으로 station_id 조회
    station_id = get_station_id_for_company(company_id, conn)

    # 해당 관측소의 월별 평균 기상 데이터 (과거 전체 평균)
    query_future_weather = """
    SELECT
        target_month  AS `월`,
        AVG(avg_temp)      AS `평균기온`,
        AVG(avg_max_temp)  AS `최고기온평균`,
        AVG(avg_min_temp)  AS `최저기온평균`,
        AVG(avg_humidity)  AS `평균상대습도`
    FROM Weather_Data
    WHERE station_id = %s
    GROUP BY target_month
    ORDER BY target_month
    """
    monthly_weather = pd.read_sql(query_future_weather, conn, params=(station_id,))
    conn.close()

    current_yr = int(last_row['년'])
    current_mh = int(last_row['월'])
    future_rows = []

    for _ in range(6):
        current_mh += 1
        if current_mh > 12:
            current_mh = 1
            current_yr += 1

        off_days, is_holiday = get_calendar_features(current_yr, current_mh)

        w_match = monthly_weather[monthly_weather['월'] == current_mh]
        if w_match.empty:
            # 기상 데이터 없을 경우 feature_defaults에서 대체
            w_info = {
                '평균기온':     feature_defaults.get('평균기온', 13.0),
                '최고기온평균': feature_defaults.get('최고기온평균', 18.0),
                '최저기온평균': feature_defaults.get('최저기온평균', 8.0),
                '평균상대습도': feature_defaults.get('평균상대습도', 65.0),
            }
        else:
            w_info = w_match.iloc[0]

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

    features = [
        '년', '월', 'elec_gas_ratio', '전력', '휘발유', '경유', '부탄', '도시가스',
        '평균기온', '최고기온평균', '최저기온평균', '평균상대습도', '비조업일수', '명절유무'
    ]
    future_df['pred_emission'] = model.predict(future_df[features])

    pred_df = future_df[[
        'company_id', '년', '월', 'pred_emission',
        '전력', '도시가스', '평균기온', '비조업일수', '명절유무'
    ]].rename(columns={
        '전력':       'input_elec',
        '도시가스':   'input_gas',
        '평균기온':   'input_avg_temp',
        '비조업일수': 'off_days',
        '명절유무':   'is_holiday',
    })

    return pred_df, future_df
# ==========================================
# 4. DB 저장
def save_predictions_to_db(pred_df, model_version="v1.0"):
    if pred_df.empty:
        return
    try:
        conn   = mysql.connector.connect(**DB_CONFIG)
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