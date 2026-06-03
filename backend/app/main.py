from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import pandas as pd
import numpy as np
import mysql.connector
import io

app = FastAPI()

# 프론트엔드 통신을 위한 CORS 설정
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_CONFIG = {
    'host': 'localhost',
    'user': 'root',
    'password': '2003',
    'database': 'CarbonDB'
}

# DB에서 탄소 배출계수 가져오는 함수
def get_carbon_factors():
    factors = {}
    try:
        conn = mysql.connector.connect(**DB_CONFIG)
        cursor = conn.cursor(dictionary=True)
        cursor.execute("SELECT target_year, energy_code, emission_factor FROM Carbon_Factor")
        rows = cursor.fetchall()
        for row in rows:
            year = int(row['target_year'])
            code = row['energy_code']
            if year not in factors: factors[year] = {}
            factors[year][code] = float(row['emission_factor'])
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
        
        # 5. 데이터 변환 및 계산
        for _, row in df.iterrows():
            year = int(row['년'])
            month = int(row['월'])
            
            # 시계열 변환 (Sine/Cosine)
            month_sin = float(np.sin(2 * np.pi * (month - 1) / 12))
            month_cos = float(np.cos(2 * np.pi * (month - 1) / 12))
            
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

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"처리 중 오류 발생: {str(e)}")
    finally:
        if 'conn' in locals() and conn.is_connected(): conn.close()

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)