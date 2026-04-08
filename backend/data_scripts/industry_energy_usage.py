import requests
import pandas as pd
import time
import mysql.connector
from urllib.parse import unquote

# 1. 설정
url = 'http://apis.data.go.kr/B553530/GHG_LIST_040/GHG_LIST_04_02_20220831_VIEW01'.strip()
api_key = unquote('n5wdfhhMKWo7B0HZwRkJ4SoM4eMCSzoYgV7w4UOOxvvVq1fDV9k8m6RutJWilv/1iiI3rwm5nnZa6fh2p4ZmCg==')

db_config = {
    'host': 'localhost',
    'user': 'root',
    'password': '2003', 
    'database': 'CarbonDB'
}

# 추출할 에너지원 리스트 (필터링 조건)
target_energies = ['전력', '휘발유', '경유', '부탄', '도시가스(LPG)', '도시가스(LNG)', '도시가스']

start_year, end_year = 2018, 2025 
years = [str(y) for y in range(start_year, end_year + 1)]
q4_list = ['28123'] 
all_records = []

print(f"--- 모든 페이지 순회하며 에너지원 데이터 수집 시작 ---")

# --- 데이터 수집 루프 ---
for year in years:
    for target_q4 in q4_list:
        page_no = 1  # 페이지 번호 초기화
        
        while True:  # 모든 페이지를 다 읽을 때까지 반복
            params = {
                'ServiceKey': api_key,
                'pageNo': str(page_no),
                'numOfRows': '100',  # 한 번에 최대 100개씩 호출
                'apiType': 'JSON',
                'q1': year,
                'q4': target_q4 
            }

            try:
                response = requests.get(url, params=params, timeout=15)
                if response.status_code == 200:
                    data = response.json()
                    body = data.get('response', {}).get('body', {})
                    
                    # 아이템 리스트 추출
                    items_container = body.get('items', {})
                    if isinstance(items_container, dict):
                        items = items_container.get('item', [])
                    else:
                        items = []
                    
                    if not items: # 더 이상 데이터가 없으면 종료
                        break
                    
                    for item in items:
                        eng_name = item.get('ENGSRC_NM', '').strip()
                        
                        # 필터링: 우리가 원하는 에너지원만 리스트에 담기
                        if eng_name in target_energies:
                            all_records.append({
                                'TRGT_YEAR': item.get('TRGT_YEAR'),
                                'KSIC_CD': item.get('KSIC_CD'),
                                'ENGSRC_NM': eng_name,
                                'VALUE': float(str(item.get('ENGY_CNSM_QNTY_NIDVAL', 0)).replace(',', ''))
                            })
                    
                    # 현재까지 읽은 양이 전체 개수보다 많거나 같으면 종료
                    total_count = int(body.get('totalCount', 0))
                    if page_no * 100 >= total_count:
                        break
                    
                    page_no += 1  # 다음 페이지로 이동
                    print(f" > {year}년 / {target_q4}: {page_no}페이지로 이동 중...")
                else:
                    print(f" > API 에러: {response.status_code}")
                    break
            except Exception as e:
                print(f" > 오류 발생: {e}")
                break
            
            time.sleep(0.2) # API 서버 부하 방지

# --- DB 저장 로직 (이하 동일) ---
if all_records:
    df = pd.DataFrame(all_records)
    # 데이터가 중복 수집될 수 있으므로 그룹화하여 정제
    df_summary = df.groupby(['TRGT_YEAR', 'KSIC_CD', 'ENGSRC_NM'])['VALUE'].agg(['sum', 'mean', 'std', 'count']).reset_index()
    df_summary = df_summary.fillna(0)

    try:
        conn = mysql.connector.connect(**db_config)
        cursor = conn.cursor()
        
        insert_query = """
        INSERT INTO Industry_Energy_Usage 
        (target_year, industry_code, energy_name, total_usage, avg_usage, std_usage, business_count)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE
        total_usage = VALUES(total_usage),
        avg_usage = VALUES(avg_usage),
        std_usage = VALUES(std_usage),
        business_count = VALUES(business_count);
        """
        
        data_to_db = [tuple(x) for x in df_summary.values]
        cursor.executemany(insert_query, data_to_db)
        conn.commit()
        print(f"\n✅ DB 저장 완료: 총 {len(data_to_db)}개 에너지원 항목 반영됨")
        
    except mysql.connector.Error as err:
        print(f"❌ DB 오류: {err}")
    finally:
        if conn.is_connected():
            cursor.close()
            conn.close()
else:
    print("⚠️ 수집된 데이터가 없습니다.")