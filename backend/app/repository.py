"""MySQL persistence adapter for the ACTUAL EcoDB supplied as sql.sql (2026-11-22).

No migrations. Writes only to service companies; existing training/demo data is protected.
The frontend's company_id and industry_code are accepted for legacy API compatibility,
but neither is stored: the supplied companies table has no columns for them.
"""
from __future__ import annotations

import json
from datetime import date, datetime
from fastapi import HTTPException
from db import connection

# Only used when this station has no rows in weather_monthly. The labels come
# from the supplied original Dashboard.jsx and are not a new external lookup.
STATION_REGIONS = {
    108: '서울', 133: '대전', 101: '춘천', 119: '수원', 131: '청주',
    143: '대구', 146: '전주', 156: '광주', 159: '부산', 184: '제주',
}


def iso(v):
    if isinstance(v, (date, datetime)):
        return v.strftime('%Y-%m')
    return str(v)[:7]


def _rows(cur):
    return cur.fetchall()


def station_region(cur, station_id: int) -> str:
    """Use existing KMA station label as the required region without modifying React."""
    cur.execute('''SELECT station_name FROM weather_monthly
                   WHERE station_id=%s ORDER BY weather_month DESC LIMIT 1''', (station_id,))
    row = cur.fetchone()
    if row and (row['station_name'] or '').strip():
        return row['station_name'].strip()[:100]
    fallback = STATION_REGIONS.get(station_id)
    if fallback:
        return fallback
    raise HTTPException(422, 'DB에 없는 관측소입니다. 기상 관측소 ID를 확인하세요.')


def store_upload(external_id: str, name: str, industry: str,
                 station: int, rows: list[dict]):
    """Atomically upsert a service company and both monthly tables.

    Existing training/demo companies are never overwritten. company_name is the
    ONLY unique business identifier supplied by the actual EcoDB schema.
    """
    with connection() as con:
        cur = con.cursor(dictionary=True)
        try:
            region = station_region(cur, station)
            cur.execute('''SELECT company_id,company_name,region,station_id,data_purpose
                           FROM companies WHERE company_name=%s FOR UPDATE''', (name,))
            existing = cur.fetchone()
            if existing:
                if existing['data_purpose'] != 'service':
                    raise HTTPException(409, '기존 학습/시연 기업 데이터는 업로드로 수정할 수 없습니다.')
                if int(existing['station_id'] or 0) != station:
                    raise HTTPException(409, '같은 기업명에 다른 관측소가 등록되어 있습니다.')
                cid = int(existing['company_id'])
            else:
                cur.execute('''INSERT INTO companies
                    (company_name,region,station_id,data_purpose)
                    VALUES (%s,%s,%s,'service')''', (name, region, station))
                cid = int(cur.lastrowid)

            for r in rows:
                when = r['month'] + '-01'
                cur.execute('''INSERT INTO monthly_energy_usage
                    (company_id,usage_month,city_gas,electricity,gasoline,diesel,heat,source)
                    VALUES (%s,%s,%s,%s,%s,%s,%s,'service_upload')
                    ON DUPLICATE KEY UPDATE
                    city_gas=VALUES(city_gas),electricity=VALUES(electricity),
                    gasoline=VALUES(gasoline),diesel=VALUES(diesel),heat=VALUES(heat),
                    source=VALUES(source)''',
                    (cid, when, r['city_gas'], r['electricity'], r['gasoline'],r['diesel'],r['heat']))
                cur.execute('''INSERT INTO monthly_emissions
                    (company_id,emission_month,emission_value,source)
                    VALUES (%s,%s,%s,'service_upload')
                    ON DUPLICATE KEY UPDATE
                    emission_value=VALUES(emission_value),source=VALUES(source)''',
                    (cid, when, r['emission_value']))
            return cid
        finally:
            cur.close()


def company_history(company_id: int):
    with connection() as con:
        cur = con.cursor(dictionary=True)
        try:
            cur.execute('''SELECT company_id,company_name,region,station_id,data_purpose
                           FROM companies WHERE company_id=%s''', (company_id,))
            company = cur.fetchone()
            if company is None:
                raise HTTPException(404, '기업을 찾을 수 없습니다.')
            cur.execute('''SELECT u.usage_month AS month,
                               u.city_gas,u.electricity,u.gasoline,u.diesel,u.heat,
                               e.emission_value
                           FROM monthly_energy_usage u
                           INNER JOIN monthly_emissions e
                             ON e.company_id=u.company_id AND e.emission_month=u.usage_month
                           WHERE u.company_id=%s AND e.emission_value IS NOT NULL
                           ORDER BY u.usage_month''', (company_id,))
            return company, [{**r, 'month':iso(r['month'])} for r in _rows(cur)]
        finally:
            cur.close()


def station_weather(station_id: int):
    with connection() as con:
        cur = con.cursor(dictionary=True)
        try:
            cur.execute('''SELECT weather_month,avg_temp,avg_max_temp,avg_min_temp,avg_humidity
                           FROM weather_monthly WHERE station_id=%s ORDER BY weather_month''', (station_id,))
            return [{**r, 'weather_month':iso(r['weather_month'])} for r in _rows(cur)]
        finally:
            cur.close()


def all_stations():
    with connection() as con:
        cur = con.cursor(dictionary=True)
        try:
            cur.execute('''SELECT station_id, MAX(station_name) AS station_name, COUNT(*) AS months
                           FROM weather_monthly GROUP BY station_id ORDER BY station_id''')
            return _rows(cur)
        finally:
            cur.close()


def all_companies():
    with connection() as con:
        cur = con.cursor(dictionary=True)
        try:
            cur.execute('''SELECT company_id,company_name,region,station_id,data_purpose
                           FROM companies ORDER BY company_id''')
            return _rows(cur)
        finally:
            cur.close()


def store_prediction(company_id: int, forecast: dict) -> int:
    """Atomic write to forecast_runs + forecast_results under ACTUAL enum/JSON schema."""
    snapshot = forecast.get('input_snapshot')
    if not isinstance(snapshot, dict):
        raise ValueError('예측 입력 스냅샷이 없습니다.')
    if len(forecast.get('predictions', [])) != 3:
        raise ValueError('3개월 예측값이 모두 필요합니다.')
    if forecast['weather_method'] != 'historical_average':
        raise ValueError('DB weather_method ENUM과 일치하지 않습니다.')
    with connection() as con:
        cur = con.cursor()
        try:
            cur.execute('''INSERT INTO forecast_runs
                (company_id,base_month,model_version,weather_method,station_id,input_snapshot,status)
                VALUES (%s,%s,%s,%s,%s,%s,'completed')''',
                (company_id, forecast['base_month']+'-01', forecast['model_version'],
                 forecast['weather_method'], forecast['station_id'],
                 json.dumps(snapshot, ensure_ascii=False, allow_nan=False)))
            run_id = int(cur.lastrowid)
            cur.executemany('''INSERT INTO forecast_results
                    (run_id,horizon,target_month,predicted_emission)
                    VALUES (%s,%s,%s,%s)''',
                [(run_id, p['horizon'], p['target_month']+'-01',p['predicted_emission'])
                 for p in forecast['predictions']])
            return run_id
        finally:
            cur.close()


def latest_forecast(company_id: int):
    with connection() as con:
        cur = con.cursor(dictionary=True)
        try:
            cur.execute('''SELECT run_id,base_month,model_version,weather_method,station_id,
                                  input_snapshot,created_at
                           FROM forecast_runs
                           WHERE company_id=%s AND status='completed'
                           ORDER BY run_id DESC LIMIT 1''', (company_id,))
            run = cur.fetchone()
            if run is None:
                return None
            cur.execute('''SELECT horizon,target_month,predicted_emission
                           FROM forecast_results WHERE run_id=%s ORDER BY horizon''',
                        (run['run_id'],))
            predictions=[{**r,'target_month':iso(r['target_month'])} for r in _rows(cur)]
            return {**run,'base_month':iso(run['base_month']),
                    'model_name':'XGBoost Recursive', 'predictions':predictions}
        finally:
            cur.close()
