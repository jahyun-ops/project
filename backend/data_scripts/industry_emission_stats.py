import requests
import pandas as pd
import time
import mysql.connector
from urllib.parse import unquote

# 1. 설정 (API 및 DB 정보)
url = 'http://apis.data.go.kr/B553530/GHG_LIST_040/GHG_LIST_04_03_20220831_VIEW01'.strip()
api_key = unquote('n5wdfhhMKWo7B0HZwRkJ4SoM4eMCSzoYgV7w4UOOxvvVq1fDV9k8m6RutJWilv/1iiI3rwm5nnZa6fh2p4ZmCg==')

# DB 접속 정보 (본인의 설정에 맞게 수정하세요)
db_config = {
    'host': 'localhost',
    'user': 'root',
    'password': '2003', 
    'database': 'EcoDB'
}

#industry_code 테이블의 모든 코드 가져오기
def get_all_industry_codes():
    codes = []
    try:
        conn = mysql.connector.connect(**db_config)
        cursor = conn.cursor()
        # industry_code 테이블에서 코드만 조회
        cursor.execute("SELECT industry_code FROM Industry_Code")
        rows = cursor.fetchall()
        codes = [str(row[0]) for row in rows] # API 쿼리를 위해 문자열로 변환
        return codes
    except mysql.connector.Error as err:
        print(f"업종 코드 로드 실패: {err}")
        return []
    finally:
        if 'conn' in locals() and conn.is_connected():
            conn.close()


q4_list = get_all_industry_codes()
if not q4_list:
    print("업종 코드가 없습니다. 프로그램을 종료합니다.")
    exit()
    
start_year, end_year = 2018, 2025 
years = [str(y) for y in range(start_year, end_year + 1)]
summary_data = []

print(f"--- 데이터 수집 및 DB 저장 시작 ---")

# --- 데이터 수집 루프 ---
for year in years:
    print(f"\n[{year}년 데이터 수집 중...]")
    for target_q4 in q4_list:
        params = {
            'ServiceKey': api_key,
            'pageNo': '1',
            'numOfRows': '10', 
            'apiType': 'JSON',
            'q1': year, 
            'q4': target_q4 
        }

        try:
            response = requests.get(url, params=params, timeout=15)
            if response.status_code == 200:
                data = response.json()
                body = data.get('response', {}).get('body', {})
                total_count = body.get('totalCount', 0)
                
                if total_count and int(total_count) > 0:
                    # DB 컬럼 구조에 맞게 데이터 정리
                    row = (
                        year,
                        int(target_q4),
                        float(body.get('total_ghg', 0)),
                        float(body.get('avg_ghg', 0)),
                        float(body.get('stddev_ghg', 0)),
                        int(total_count)
                    )
                    summary_data.append(row)
                    print(f" > {year}년 / 코드 {target_q4}: 수집 성공")
        except Exception as e:
            print(f" > 오류 발생: {e}")
        time.sleep(0.2)

# --- DB 저장 로직 ---
if summary_data:
    try:
        # DB 연결
        conn = mysql.connector.connect(**db_config)
        cursor = conn.cursor()

        # 데이터 삽입 쿼리 (중복 데이터가 있을 경우 업데이트하는 로직 포함)
        insert_query = """
        INSERT INTO Industry_Emission_Stats 
        (target_year, industry_code, total_emission, avg_emission, std_emission, business_count)
        VALUES (%s, %s, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE
        total_emission = VALUES(total_emission),
        avg_emission = VALUES(avg_emission),
        std_emission = VALUES(std_emission),
        business_count = VALUES(business_count)
        """

        # 대량 삽입 (executemany가 효율적입니다)
        cursor.executemany(insert_query, summary_data)
        conn.commit()
        
        print("\n" + "="*50)
        print(f"성공: {cursor.rowcount}개의 행이 DB에 저장/업데이트되었습니다.")
        print("="*50)

    except mysql.connector.Error as err:
        print(f"DB 오류: {err}")
    finally:
        if conn.is_connected():
            cursor.close()
            conn.close()
else:
    print("저장할 데이터가 없습니다.")