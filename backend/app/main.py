from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import pandas as pd
import numpy as np
import mysql.connector
import io
import joblib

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
        cursor.execute(company_sql, (company_id, company_name, industry_code))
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
                company_id, year, month, month_sin, month_cos,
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
        (company_id, target_year, target_month, month_sin, month_cos, 
         elec_usage, gasline_usage, diesel_usage, butane_usage, gas_usage, total_emission)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE 
        month_sin = VALUES(month_sin), 
        month_cos = VALUES(month_cos),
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
    # 가짜 데이터/DB 조회 예시 (프론트 규격 일치화)
    # 실제 구현 시: SELECT target_year, target_month, total_emission, is_anomaly FROM ...
    mock_history = [
        {"target_year": 2024, "target_month": 1, "total_emission": 240.5, "is_anomaly": 0},
        {"target_year": 2024, "target_month": 2, "total_emission": 310.2, "is_anomaly": 1}, # 이상치
        {"target_year": 2024, "target_month": 3, "total_emission": 225.0, "is_anomaly": 0},
    ]
    return mock_history


# (2) 섹션 2: 6개월 탄소 배출 및 조업 환경 예측 데이터
@app.get("/api/analysis/forecast/{company_id}")
def get_forecast_data(company_id: str):
    # 프론트가 요구하는 actual, connectionPoint, predict 결합 구조 반환
    return {
        "actual": [
            {"date": "24.10", "actual": 210, "input_avg_temp": 15.2, "off_days": 8},
            {"date": "24.11", "actual": 230, "input_avg_temp": 8.1, "off_days": 9}
        ],
        "connectionPoint": [
            {"date": "24.12", "actual": 250, "predict": 250, "input_avg_temp": 2.0, "off_days": 10}
        ],
        "predict": [
            {"date": "25.01", "predict": 275, "input_avg_temp": -1.5, "off_days": 11},
            {"date": "25.02", "predict": 260, "input_avg_temp": 0.5, "off_days": 8}
        ]
    }


# (3) 섹션 3: 에너지 효율 레이더 차트 데이터
@app.get("/api/analysis/comparison/{company_id}")
def get_radar_data(company_id: str):
    return [
        {"subject": "전력 효율", "company": 85, "average": 65},
        {"subject": "가스 가성비", "company": 70, "average": 75},
        {"subject": "유류 최적화", "company": 90, "average": 60},
        {"subject": "기후 대처력", "company": 65, "average": 70},
        {"subject": "공휴일 조업도", "company": 80, "average": 55}
    ]


# (4) 섹션 4: 중요 기여도 인자 변수 데이터
@app.get("/api/analysis/top-feature/{company_id}")
def get_top_feature(company_id: str):
    return {
        "top_feature_name": "input_avg_temp", # 프론트 매핑 테이블에 의해 '평균 기온'으로 자동 변환됨
        "top_feature_importance": 42.5
    }
    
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