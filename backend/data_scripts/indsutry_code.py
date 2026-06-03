import pandas as pd
import mysql.connector
import numpy as np

# 1. DB 접속 설정
db_config = {
    'host': 'localhost',
    'user': 'root',
    'password': '2003', 
    'database': 'EcoDB'
}

def upload_industry_codes(file_path):
    try:
        # 2. CSV 파일 읽기
        # 파일에 헤더(컬럼명)가 없는 경우 names를 지정합니다.
        df = pd.read_csv(file_path, encoding='cp949', names=['industry_name', 'industry_code'])
        
        # 데이터 정제: 결측치 제거 및 타입 변환
        df = df.dropna()
        
        # DB 연결
        conn = mysql.connector.connect(**db_config)
        cursor = conn.cursor()

        # 3. SQL 쿼리 준비
        # 테이블명과 컬럼명은 본인의 DB 설정에 맞게 수정하세요.
        insert_query = """
        INSERT INTO Industry_Code (industry_code, industry_name)
        VALUES (%s, %s)
        """

        # 4. 데이터 저장용 튜플 리스트 생성
        data_to_db = []
        for _, row in df.iterrows():
            data_to_db.append((
                int(row['industry_code']),
                str(row['industry_name'])
            ))

        # 5. 데이터 삽입 실행
        cursor.executemany(insert_query, data_to_db)
        conn.commit()
        
        print(f"성공: {len(data_to_db)}개의 업종 코드 데이터가 저장되었습니다.")

    except Exception as e:
        print(f"오류 발생: {e}")
    finally:
        if 'conn' in locals() and conn.is_connected():
            cursor.close()
            conn.close()

# 파일 실행
upload_industry_codes('data\표준업종코드.csv')