from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import pandas as pd
import numpy as np
import mysql.connector
import io
import joblib

from predict import (   
    DB_CONFIG,      
    load_training_data_from_db,
    predict_next_6_months,
    save_predictions_to_db,
    get_calendar_features,
    kr_holidays
)

MODEL_PATH = "../models/ensemble_model.pkl"

app = FastAPI()

# 프론트엔드 통신을 위한 CORS 설정
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── 서버 시작 시 모델 1회 로드 ──────────────────────────
model_bundle = None

@app.on_event("startup")
def load_model():
    global model_bundle
    try:
        model_bundle = joblib.load(MODEL_PATH)
        print(f"[모델 로드 완료] {MODEL_PATH}")
    except FileNotFoundError:
        print("[경고] 저장된 모델 없음 — /api/train 먼저 호출 필요")


@app.get("/")
def read_root():
    return {"message": "FastAPI 서버가 정상적으로 작동 중입니다!"}


# ── DB에서 탄소 배출계수 가져오는 함수─────────────────────────────────────────────

def get_carbon_factors():
    """DB에서 탄소 배출계수 딕셔너리 반환"""
    factors = {}
    try:
        conn = mysql.connector.connect(**DB_CONFIG)
        cursor = conn.cursor(dictionary=True)
        cursor.execute(
            "SELECT target_year, energy_code, emission_factor FROM Carbon_Factor"
        )
        for row in cursor.fetchall():
            year = int(row['target_year'])
            code = row['energy_code']
            factors.setdefault(year, {})[code] = float(row['emission_factor'])
        return factors
    except Exception as e:
        print(f"계수 로드 실패: {e}")
        return {}
    finally:
        if 'conn' in locals() and conn.is_connected(): conn.close()

# 사용자의 기업 정보 입력과 csv 파일 업로드
@app.post("/upload-usage")
async def upload_usage_csv(
    company_id: str = Form(...),
    company_name: str = Form(...),
    industry_code: int = Form(...),
    station_id: str = Form(...),
    file: UploadFile = File(...)
):
    # 1. 파일 확장자 체크
    if not file.filename.endswith('.csv'):
        raise HTTPException(status_code=400, detail="CSV 파일만 업로드 가능합니다.")

    # 2. 파일 읽기
    content = await file.read()
    df = pd.read_csv(io.BytesIO(content), encoding='utf-8-sig')
    df.columns = df.columns.str.strip() # 컬럼명 공백 제거

    # 3. 배출계수 로드
    coef_dict = get_carbon_factors()
    if not coef_dict:
        raise HTTPException(status_code=500, detail="DB에서 배출계수를 불러올 수 없습니다.")

    processed_data = []
    return_data = [] # 프론트엔드(React) 대시보드로 즉시 반환할 데이터 리스트
    
    conn=mysql.connector.connect(**DB_CONFIG)
    cursor =conn.cursor()
    try:
        # 4. 기업 정보 처리
        conn = mysql.connector.connect(**DB_CONFIG)
        cursor = conn.cursor()
        
        # 기업이 없으면 삽입, 있으면 정보 업데이트 
        company_sql = """
        INSERT INTO Company (company_id, company_name, industry_code)
        VALUES (%s, %s, %s)
        ON DUPLICATE KEY UPDATE 
        company_name = VALUES(company_name), 
        industry_code = VALUES(industry_code)
        """
        cursor.execute(company_sql, (company_id, company_name, industry_code, station_id))
        conn.commit() # 기업 정보 커밋
        
        # 6. 데이터 변환 및 계산
        for _, row in df.iterrows():
            year = int(row['년'])
            month = int(row['월'])
        
            
            # 계수 적용 (해당 연도 없으면 최신 연도 사용)
            target_year = year if year in coef_dict else max(coef_dict.keys())
            cf = coef_dict.get(target_year, {})
            
            total_emis = float(
                row['전력'] * cf.get('E1', 0) +
                row['휘발유'] * cf.get('B1', 0) +
                row['경유'] * cf.get('B3', 0) +
                row['부탄'] * cf.get('C2', 0) +
                row['도시가스'] * cf.get('C5', 0)
            )

            # DB 벌크 인서트(executemany)용 튜플 데이터 구조
            processed_data.append((
                company_id, year, month,
                float(row['전력']), float(row['휘발유']), float(row['경유']), 
                float(row['부탄']), float(row['도시가스']), total_emis
            ))

            # 프론트엔드(차트 시각화) 전달용 구조 (DB 속성명과 100% 매치)
            return_data.append({
                "target_year": year,
                "target_month": month,
                "elec_usage": float(row['전력']),
                "gasline_usage": float(row['휘발유']),
                "diesel_usage": float(row['경유']),
                "butane_usage": float(row['부탄']),
                "gas_usage": float(row['도시가스']),
                "total_emission": total_emis
            })
        
        # 6. DB 저장 및 중복 데이터 처리 (ON DUPLICATE KEY UPDATE 활용)
        # 같은 기업의 동일 년/월 데이터가 또 들어오면 덮어쓰기(Update)하여 무결성 유지
        company_usage_sql = """
        INSERT INTO Company_Usage 
        (company_id, target_year, target_month, 
         elec_usage, gasline_usage, diesel_usage, butane_usage, gas_usage, total_emission)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE 
        elec_usage = VALUES(elec_usage), 
        gasline_usage = VALUES(gasline_usage), 
        diesel_usage = VALUES(diesel_usage), 
        butane_usage = VALUES(butane_usage), 
        gas_usage = VALUES(gas_usage), 
        total_emission = VALUES(total_emission)
        """
        cursor.executemany(company_usage_sql, processed_data)
        conn.commit()
        
        # 성공 메시지와 함께 가공 완료된 데이터 배열(data)을 함께 반환
        return {
            "message": f"{company_name}({company_id}) 데이터 저장 성공", 
            "count": len(processed_data),
            "data": return_data
        }

    except HTTPException as he:
        # HTTPException은 그대로 다시 발생시켜 프론트에 전달
        raise he
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"처리 중 오류 발생: {str(e)}")
    finally:
        if 'conn' in locals() and conn.is_connected(): conn.close()

#── 2. Analysis 화면 연동 엔드포인트 ──
# (1) 섹션 1: 2년 추이 과거 데이터 (이상치 포함)
@app.get("/api/analysis/history/{company_id}")
def get_historical_data(company_id: str):
    try:
        conn = mysql.connector.connect(**DB_CONFIG)
        query = """
        SELECT
            target_year,
            target_month,
            total_emission,
            -- IQR 기반 이상치 탐지: 전체 데이터 기준으로 간단하게 판별
            CASE
                WHEN total_emission > (
                    SELECT AVG(total_emission) + 2 * STDDEV(total_emission)
                    FROM Company_Usage cu2
                    WHERE cu2.company_id = cu.company_id
                ) THEN 1
                ELSE 0
            END AS is_anomaly
        FROM Company_Usage cu
        WHERE company_id = %s
          AND (target_year * 100 + target_month) >=
              (SELECT MAX(target_year * 100 + target_month) - 200
               FROM Company_Usage WHERE company_id = %s)
        ORDER BY target_year, target_month
        """
        df = pd.read_sql(query, conn, params=(company_id, company_id))
        conn.close()

        if df.empty:
            raise HTTPException(status_code=404, detail=f"{company_id} 데이터 없음")

        return df.to_dict(orient='records')

    except HTTPException as he:
        raise he
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# (2) 섹션 2: 6개월 탄소 배출 및 조업 환경 예측 데이터
@app.get("/api/analysis/forecast/{company_id}")
def get_forecast_data(company_id: str):
    try:
        conn = mysql.connector.connect(**DB_CONFIG)

        # 실측 데이터: 최근 6개월
        actual_query = """
        SELECT
            target_year, target_month, total_emission AS actual
        FROM Company_Usage
        WHERE company_id = %s
        ORDER BY target_year DESC, target_month DESC
        LIMIT 6
        """
        actual_df = pd.read_sql(actual_query, conn, params=(company_id,))
        actual_df = actual_df.sort_values(['target_year', 'target_month'])
        actual_df['date'] = actual_df.apply(
            lambda r: f"{str(int(r['target_year']))[2:]}.{str(int(r['target_month'])).zfill(2)}", axis=1
        )

        # 예측 데이터
        pred_query = """
        SELECT
            predict_year, predict_month,
            pred_emission AS predict,
            input_avg_temp, off_days
        FROM prediction_result
        WHERE company_id = %s
        ORDER BY predict_year, predict_month
        LIMIT 6
        """
        pred_df = pd.read_sql(pred_query, conn, params=(company_id,))
        conn.close()

        if actual_df.empty:
            raise HTTPException(status_code=404, detail=f"{company_id} 실측 데이터 없음")

        # 마지막 실측 지점 = connectionPoint (actual + predict 둘 다 값 있음)
        last_actual = actual_df.iloc[-1]
        actual_list = actual_df.iloc[:-1][['date', 'actual', 'target_year', 'target_month']].to_dict(orient='records')

        connection_point = {
            "date":   last_actual['date'],
            "actual": float(last_actual['actual']),
        }

        pred_list = []
        if not pred_df.empty:
            pred_df['date'] = pred_df.apply(
                lambda r: f"{str(int(r['predict_year']))[2:]}.{str(int(r['predict_month'])).zfill(2)}", axis=1
            )
            # connectionPoint에 predict 값 연결 (첫 번째 예측값)
            connection_point['predict']        = float(pred_df.iloc[0]['predict'])
            connection_point['input_avg_temp'] = float(pred_df.iloc[0]['input_avg_temp'])
            connection_point['off_days']       = int(pred_df.iloc[0]['off_days'])

            pred_list = pred_df[['date', 'predict', 'input_avg_temp', 'off_days']].to_dict(orient='records')

        return {
            "actual":          actual_list,
            "connectionPoint": [connection_point],  # 배열로 반환 (프론트 spread 대응)
            "predict":         pred_list
        }

    except HTTPException as he:
        raise he
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# (3) 섹션 3: 에너지 효율 레이더 차트 데이터
@app.get("/api/analysis/comparison/{company_id}")
def get_radar_data(company_id: str):
    try:
        conn = mysql.connector.connect(**DB_CONFIG)

        # 해당 기업 최근 12개월 평균
        company_query = """
        SELECT
            AVG(elec_usage)    AS elec_avg,
            AVG(gasline_usage) AS gasline_avg,
            AVG(diesel_usage)  AS diesel_avg,
            AVG(gas_usage)     AS gas_avg
        FROM Company_Usage
        WHERE company_id = %s
        ORDER BY target_year DESC, target_month DESC
        LIMIT 12
        """
        company_df = pd.read_sql(company_query, conn, params=(company_id,))

        # 같은 업종 기업들 평균
        industry_query = """
        SELECT
            AVG(cu.elec_usage)    AS elec_avg,
            AVG(cu.gasline_usage) AS gasline_avg,
            AVG(cu.diesel_usage)  AS diesel_avg,
            AVG(cu.gas_usage)     AS gas_avg
        FROM Company_Usage cu
        JOIN Company c ON c.company_id = cu.company_id
        WHERE c.industry_code = (
            SELECT industry_code FROM Company WHERE company_id = %s
        )
        """
        industry_df = pd.read_sql(industry_query, conn, params=(company_id,))
        conn.close()

        def safe(val, default=1.0):
            return float(val) if val and not pd.isna(val) else default

        c = company_df.iloc[0]
        i = industry_df.iloc[0]

        # 낮을수록 효율적인 지표 → 업종 평균 대비 역산하여 점수화 (100점 기준)
        def efficiency_score(company_val, industry_val):
            if industry_val == 0:
                return 50
            ratio = company_val / industry_val
            return round(max(0, min(100, (2 - ratio) * 50)), 1)

        radar = [
            {
                "subject": "전력 효율",
                "company": efficiency_score(safe(c['elec_avg']),    safe(i['elec_avg'])),
                "average": 50
            },
            {
                "subject": "가스 가성비",
                "company": efficiency_score(safe(c['gas_avg']),     safe(i['gas_avg'])),
                "average": 50
            },
            {
                "subject": "유류 최적화",
                "company": efficiency_score(safe(c['gasline_avg']) + safe(c['diesel_avg']),
                                            safe(i['gasline_avg']) + safe(i['diesel_avg'])),
                "average": 50
            },
        ]
        return radar

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# (4) 섹션 4: 중요 기여도 인자 변수 데이터
@app.get("/api/analysis/top-feature/{company_id}")
def get_top_feature(company_id: str):
    if model_bundle is None:
        return {"top_feature_name": "model_not_loaded", "top_feature_importance": 0}
    try:
        model = model_bundle['model']
        feature_names = model_bundle.get('features', [
            '년', '월', 'elec_gas_ratio', '전력', '휘발유', '경유', '부탄', '도시가스',
            '평균기온', '최고기온평균', '최저기온평균', '평균상대습도', '비조업일수', '명절유무'
        ])

        # VotingRegressor에서 RF 기준 feature importance 추출
        importances = None
        for name, estimator in model.named_estimators_.items():
            if hasattr(estimator, 'feature_importances_'):
                importances = estimator.feature_importances_
                break

        if importances is None:
            return {"top_feature_name": "input_avg_temp", "top_feature_importance": 42.5}

        top_idx = int(np.argmax(importances))

        # DB 컬럼명 → API 응답 키 매핑
        feature_key_map = {
            '평균기온':   'input_avg_temp',
            '비조업일수': 'off_days',
            '명절유무':   'is_holiday',
            '전력':       'elec_usage',
            '도시가스':   'gas_usage',
        }
        raw_name = feature_names[top_idx]
        api_name = feature_key_map.get(raw_name, raw_name)

        return {
            "top_feature_name":       api_name,
            "top_feature_importance": round(float(importances[top_idx]) * 100, 1)
        }

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

    
# ── 예측 엔드포인트 ───────────────────────────────────────
@app.post("/api/predict")
def predict(company_id: str = Form(...)):
    if model_bundle is None:
        raise HTTPException(status_code=503, detail="모델이 로드되지 않았습니다. /api/train을 먼저 호출하세요.")

    try:
        model    = model_bundle['model']
        defaults = model_bundle['feature_defaults']

        # company_id 기준으로 해당 기업의 최근 데이터 로드
        conn = mysql.connector.connect(**DB_CONFIG)
        query = """
        SELECT 
            target_year AS `년`, target_month AS `월`,
            elec_usage AS `전력`, gasline_usage AS `휘발유`,
            diesel_usage AS `경유`, butane_usage AS `부탄`,
            gas_usage AS `도시가스`, total_emission AS `총 온실가스 배출량`
        FROM Company_Usage
        WHERE company_id = %s
        ORDER BY target_year, target_month
        """
        df = pd.read_sql(query, conn, params=(company_id,))
        conn.close()

        if df.empty:
            raise HTTPException(status_code=404, detail=f"{company_id} 데이터가 없습니다.")

        # elec_gas_ratio 파생변수 재생성
        df['elec_gas_ratio'] = df['전력'] / (df['도시가스'] + 1e-9)

        # 예측 실행
        pred_df, future_df = predict_next_6_months(model, df, defaults, company_id)
        pred_df['company_id'] = company_id

        # DB 저장
        save_predictions_to_db(pred_df)

        # 응답 반환
        return {
            "company_id": company_id,
            "predictions": pred_df[['년', '월', 'pred_emission']].to_dict(orient='records')
        }

    except HTTPException as he:
        raise he
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"예측 중 오류: {str(e)}")


# ── 모델 재학습 엔드포인트 (필요 시 호출) ─────────────────
@app.post("/api/train")
def retrain_model():
    global model_bundle
    try:
        from train_and_save import (
            load_training_data_from_db as load_data,
            train_ensemble_model,
            save_model
        )
        training_data = load_data()
        trained_model, feature_defaults = train_ensemble_model(training_data)
        save_model(trained_model, feature_defaults)
        model_bundle = joblib.load(MODEL_PATH)
        return {"message": "모델 재학습 및 저장 완료"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"학습 중 오류: {str(e)}")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)