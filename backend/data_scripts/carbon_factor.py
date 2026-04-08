import pandas as pd
import mysql.connector

# 1. DB 접속 설정
db_config = {
    'host': 'localhost',
    'user': 'root',
    'password': '2003', 
    'database': 'CarbonDB'
}

# 2. 에너지원 코드 매핑 딕셔너리 (CSV의 코드를 이름으로 변환)
energy_map = {
    'E1': '전력',
    'C5': '도시가스',
    'C2': '부탄',
    'B3': '경유',
    'B1': '휘발유'
}

def upload_carbon_factor(file_path):
    try:
        # CSV 파일 읽기
        df = pd.read_csv(file_path, encoding='utf-8-sig')
        
        # 에너지원 이름 컬럼 추가
        df['energy_name'] = df['에너지원코드'].map(energy_map).fillna('기타')

        # DB 연결
        conn = mysql.connector.connect(**db_config)
        cursor = conn.cursor()

        insert_query = """
        INSERT INTO Carbon_Factor 
        (target_year, energy_code, energy_name, emission_factor)
        VALUES (%s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE
        energy_name = VALUES(energy_name),
        emission_factor = VALUES(emission_factor);
        """

        # 저장할 데이터 형식 준비 (대상연도, 에너지원코드, 에너지원명, 탄소배출계수)
        data_to_db = []
        for _, row in df.iterrows():
            data_to_db.append((
                int(row['대상연도']),
                row['에너지원코드'],
                row['energy_name'],
                float(row['탄소배출계수'])
            ))

        # 데이터 삽입 실행
        cursor.executemany(insert_query, data_to_db)
        conn.commit()
        
        print(f"성공: {len(data_to_db)}개의 탄소배출계수 데이터가 저장되었습니다.")

    except Exception as e:
        print(f"오류 발생: {e}")
    finally:
        if 'conn' in locals() and conn.is_connected():
            cursor.close()
            conn.close()

# 파일 실행
upload_carbon_factor('data\온실가스_탄소환산계수_.csv')