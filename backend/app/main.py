from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import pandas as pd
import numpy as np
import mysql.connector
import io

app = FastAPI()

# 프론트엔드 통신
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
def read_root():
    return {"message": "FastAPI 서버가 정상적으로 작동 중입니다!"}

DB_CONFIG = {
    'host': 'localhost',
    'user': 'root',
    'password': '2003',
    'database': 'EcoDB'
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

#사용자의 기업 정보 입력과 csv 파일 업로드
@app.post("/api/upload-usage")
async def upload_usage_csv(
    company_id: str=Form(...),
    company_name: str=Form(...),
    industry_code: int=Form(...),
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
    
    conn=mysql.connector.connect(**DB_CONFIG)
    cursor =conn.cursor()
    try:
        
        # 업종 코드 유효성 검사
        # 테이블 명은 실제 DB 설계에 맞춰 'Industry_Category' 등으로 수정하세요.
        cursor.execute("SELECT COUNT(*) FROM Industry_Code WHERE industry_code = %s", (industry_code,))
        if cursor.fetchone()[0] == 0:
            raise HTTPException(
                status_code=400, 
                detail=f"입력하신 업종 코드({industry_code})는 존재하지 않습니다. 유효한 표준업종코드를 입력해주세요."
            )
            
        # 기업 정보 처리
        #기업이 없으면 삽입, 있으면 정보 업데이트 
        company_sql = """
        INSERT INTO Company (company_id, company_name, industry_code)
        VALUES (%s, %s, %s)
        ON DUPLICATE KEY UPDATE 
        company_name = VALUES(company_name), 
        industry_code = VALUES(industry_code)
        """
        cursor.execute(company_sql, (company_id, company_name, industry_code))
        conn.commit() #기업 정보 커밋
        
        # 5. 데이터 변환 및 계산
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

            processed_data.append((
                company_id ,year, month,
                float(row['전력']), float(row['휘발유']), float(row['경유']), 
                float(row['부탄']), float(row['도시가스']), total_emis
            ))

        #Select 하기
        #만약 있으면 skip 
        # int sCnt = select 
        # if (sCnt == 0) then
        #     insert
        # } else {
        #     update or skip
        # }
        
        # 5. DB 저장
        company_usage_sql = """
        INSERT INTO Company_Usage 
        (company_id, target_year, target_month, 
         elec_usage, gasline_usage, diesel_usage, butane_usage, gas_usage, total_emission)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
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
        
        return {"message": f"{company_name}({company_id}) 데이터 저장 성공", "count": len(processed_data)}

    except HTTPException as he:
        # HTTPException은 그대로 다시 발생시켜 프론트에 전달
        raise he
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"처리 중 오류 발생: {str(e)}")
    finally:
        if 'conn' in locals() and conn.is_connected(): conn.close()

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)