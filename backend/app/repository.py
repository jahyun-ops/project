"""EcoDB SQL adapter: seven-table reference schema in db/schema.sql."""
from contextlib import contextmanager
from datetime import date, datetime
from fastapi import HTTPException
from db import connection


def iso(v):
    if isinstance(v,(date,datetime)): return v.strftime('%Y-%m')
    return str(v)[:7]


def _rows(cur):
    return cur.fetchall()


def store_upload(external_id: str, name: str, industry: str, station: int, rows: list[dict]):
    with connection() as con:
        cur=con.cursor(dictionary=True)
        try:
            cur.execute('SELECT company_id,company_name,station_id FROM companies WHERE external_company_id=%s FOR UPDATE',(external_id,))
            existed=cur.fetchone()
            if existed:
                if existed['company_name']!=name or int(existed['station_id'])!=station:
                    raise HTTPException(409,'이미 사용 중인 기업 ID입니다. 기업명과 지역을 확인하세요.')
                cid=int(existed['company_id'])
            else:
                cur.execute('''INSERT INTO companies(external_company_id,company_name,industry_code,station_id)
                    VALUES(%s,%s,%s,%s)''',(external_id,name,industry,station))
                cid=int(cur.lastrowid)
            for r in rows:
                when=r['month']+'-01'
                cur.execute('''INSERT INTO monthly_energy_usage
                  (company_id,usage_month,city_gas,electricity,gasoline,diesel,heat)
                  VALUES(%s,%s,%s,%s,%s,%s,%s) ON DUPLICATE KEY UPDATE
                  city_gas=VALUES(city_gas),electricity=VALUES(electricity),gasoline=VALUES(gasoline),
                  diesel=VALUES(diesel),heat=VALUES(heat)''',
                  (cid,when,r['city_gas'],r['electricity'],r['gasoline'],r['diesel'],r['heat']))
                cur.execute('''INSERT INTO monthly_emissions(company_id,emission_month,emission_value)
                    VALUES(%s,%s,%s) ON DUPLICATE KEY UPDATE emission_value=VALUES(emission_value)''',
                    (cid,when,r['emission_value']))
            return cid
        finally:cur.close()


def company_history(company_id:int):
    with connection() as con:
        cur=con.cursor(dictionary=True)
        try:
            cur.execute('''SELECT company_id,company_name,station_id,industry_code
                FROM companies WHERE company_id=%s''',(company_id,))
            company=cur.fetchone()
            if company is None: raise HTTPException(404, '기업을 찾을 수 없습니다.')
            cur.execute('''SELECT u.usage_month AS month,u.city_gas,u.electricity,u.gasoline,u.diesel,u.heat,
                    e.emission_value FROM monthly_energy_usage u
                    JOIN monthly_emissions e ON e.company_id=u.company_id AND e.emission_month=u.usage_month
                    WHERE u.company_id=%s ORDER BY u.usage_month''',(company_id,))
            series=[{**r,'month':iso(r['month'])} for r in _rows(cur)]
            return company,series
        finally:cur.close()


def station_weather(station_id:int):
    with connection() as con:
        cur=con.cursor(dictionary=True)
        try:
            cur.execute('''SELECT weather_month,avg_temp,avg_max_temp,avg_min_temp,avg_humidity
                FROM weather_monthly WHERE station_id=%s ORDER BY weather_month''',(station_id,))
            return [{**r,'weather_month':iso(r['weather_month'])} for r in _rows(cur)]
        finally:cur.close()


def all_stations():
    with connection() as con:
        cur=con.cursor(dictionary=True)
        try:
            cur.execute('''SELECT station_id,MAX(station_name) AS station_name,COUNT(*) AS months
                FROM weather_monthly GROUP BY station_id ORDER BY station_id''')
            return _rows(cur)
        finally:cur.close()


def all_companies():
    with connection() as con:
        cur=con.cursor(dictionary=True)
        try:
            cur.execute('''SELECT company_id,external_company_id,company_name,industry_code,station_id
                FROM companies ORDER BY company_id''')
            return _rows(cur)
        finally:cur.close()


def store_prediction(company_id:int, forecast:dict):
    with connection() as con:
        cur=con.cursor()
        try:
            cur.execute('''INSERT INTO forecast_runs
                (company_id,base_month,model_name,model_version,weather_method)
                VALUES(%s,%s,%s,%s,%s)''',
                (company_id,forecast['base_month']+'-01',forecast['model_name'],
                 forecast['model_version'],forecast['weather_method']))
            run_id=int(cur.lastrowid)
            cur.executemany('''INSERT INTO forecast_results(run_id,horizon,target_month,predicted_emission)
                VALUES(%s,%s,%s,%s)''',
                [(run_id,p['horizon'],p['target_month']+'-01',p['predicted_emission'])
                 for p in forecast['predictions']])
            return run_id
        finally:cur.close()


def latest_forecast(company_id:int):
    with connection() as con:
        cur=con.cursor(dictionary=True)
        try:
            cur.execute('''SELECT run_id,base_month,model_name,model_version,weather_method,created_at
                FROM forecast_runs WHERE company_id=%s ORDER BY run_id DESC LIMIT 1''',(company_id,))
            run=cur.fetchone()
            if run is None: return None
            cur.execute('''SELECT horizon,target_month,predicted_emission FROM forecast_results
                WHERE run_id=%s ORDER BY horizon''',(run['run_id'],))
            return {**run,'base_month':iso(run['base_month']),
                    'predictions':[{**r,'target_month':iso(r['target_month'])} for r in _rows(cur)]}
        finally:cur.close()
