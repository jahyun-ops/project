import requests
import pandas as pd
from datetime import datetime
import time
import mysql.connector

# 1. DB 접속 설정
db_config = {
    'host': 'localhost',
    'user': 'root',
    'password': '2003', 
    'database': 'EcoDB'
}

def save_all_weather_to_db(start_year, service_key):
    # API 설정
    url = "http://apis.data.go.kr/1360000/SfcMtlyInfoService/getMmSumry"
    current_year = datetime.now().year
    current_month = datetime.now().month

    all_weather_list = []

    print(f"--- 전국 기상 데이터 수집 시작 ({start_year} ~ 현재) ---")

    # 연도/월 반복 수집
    for year in range(start_year, current_year + 1):
        end_month = current_month if year == current_year else 12

        for month in range(1, end_month + 1):
            params = {
                'serviceKey': service_key,
                'numOfRows': '999',     
                'pageNo': '1',
                'dataType': 'JSON',     
                'year': str(year),
                'month': str(month).zfill(2)
            }

            try:
                response = requests.get(url, params=params, timeout=15)
                data = response.json()

                header = data.get('response', {}).get('header', {})
                if header.get('resultCode') != '00':
                    print(f"[{year}-{month:02d}] 호출 실패: {header.get('resultMsg')}")
                    continue

                body = data.get('response', {}).get('body', {})
                items = body.get('items', {}).get('item', [])

                if not items:
                    print(f"[{year}-{month:02d}] 데이터 없음 (발표 전)")
                    continue

                if isinstance(items, dict):
                    items = [items]

                real_items = items[0].get('month', {}).get('info', [])

                if not real_items:
                    print(f"[{year}-{month:02d}] 실제 데이터 없음")
                    continue

                # DB 업로드를 위한 튜플 형태로 데이터 정제 및 수치형 변환 함수 정의
                def float_or_none(val):
                    try:
                        return float(val) if val is not None and str(val).strip() != '' else None
                    except ValueError:
                        return None

                for it in real_items:
                    # (target_year, target_month, station_id, station_name, avg_temp, avg_max_temp, avg_min_temp, avg_humidity)
                    all_weather_list.append((
                        int(year),
                        int(month),
                        it.get('stnid'),
                        it.get('stnko'),
                        float_or_none(it.get('taavg')),
                        float_or_none(it.get('avgtamax')),
                        float_or_none(it.get('avgtamin')),
                        float_or_none(it.get('avghm'))
                    ))

                print(f"{year}-{month:02d} | 수집 완료 ({len(real_items)}개 지점)")
                time.sleep(0.2)

            except Exception as e:
                print(f"[{year}-{month:02d}] 오류 발생: {e}")
                continue
            

    # 3. DB 저장 로직 (첫 번째 코드 기반)
    if not all_weather_list:
        print("\n[알림] 수집된 데이터가 없어 DB 저장을 생략합니다.")
        return

    try:
        print(f"\n--- DB 저장 시작 (총 {len(all_weather_list)}건) ---")
        
        # DB 연결
        conn = mysql.connector.connect(**db_config)
        cursor = conn.cursor()

        # 중복 데이터가 있을 경우 최신 기상 정보로 업데이트
        insert_query = """
        INSERT INTO Weather_Data 
        (target_year, target_month, station_id, station_name, avg_temp, avg_max_temp, avg_min_temp, avg_humidity)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE
        station_name = VALUES(station_name),
        avg_temp = VALUES(avg_temp),
        avg_max_temp = VALUES(avg_max_temp),
        avg_min_temp = VALUES(avg_min_temp),
        avg_humidity = VALUES(avg_humidity);
        """

        # 데이터 삽입 실행
        cursor.executemany(insert_query, all_weather_list)
        conn.commit()
        
        print(f"성공: {len(all_weather_list)}개의 기상 데이터가 DB(Weather_Data)에 저장되었습니다.")

    except Exception as e:
        print(f"DB 저장 중 오류 발생: {e}")
    finally:
        if 'conn' in locals() and conn.is_connected():
            cursor.close()
            conn.close()


# --- 실행 ---
SERVICE_KEY = "2abd8d8397a38f51f67a054177a4ac05db61ed55e93df8e8a63950de530db49f"
save_all_weather_to_db(2018, SERVICE_KEY)