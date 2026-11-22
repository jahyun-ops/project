"""python -m db.check_schema : compare installed EcoDB tables with reference schema."""
from db import connection
REQUIRED = {
 'companies': {'company_id','external_company_id','company_name','industry_code','station_id'},
 'monthly_energy_usage': {'company_id','usage_month','city_gas','electricity','gasoline','diesel','heat'},
 'monthly_emissions': {'company_id','emission_month','emission_value'},
 'weather_monthly': {'station_id','station_name','weather_month','avg_temp','avg_max_temp','avg_min_temp','avg_humidity'},
 'emission_factors': {'energy_source','factor_year','factor_value','input_unit','output_unit','reference_source'},
 'forecast_runs': {'run_id','company_id','base_month','model_name','model_version','weather_method'},
 'forecast_results': {'run_id','horizon','target_month','predicted_emission'},
}

def inspect():
    with connection() as con:
        cur=con.cursor()
        try:
            cur.execute('''SELECT table_name,column_name FROM information_schema.columns
                WHERE table_schema=DATABASE()''')
            installed={}
            for table,col in cur.fetchall(): installed.setdefault(table.lower(),set()).add(col.lower())
            return {table:sorted(cols-installed.get(table,set())) for table,cols in REQUIRED.items()}
        finally:cur.close()

if __name__=='__main__':
    missing=inspect()
    for table,gaps in missing.items(): print(f'{table}: '+('OK' if not gaps else '필드 없음: '+', '.join(gaps)))
    if any(missing.values()):
        raise SystemExit('스키마가 다릅니다. 기존 테이블을 삭제하지 말고 SHOW CREATE TABLE 결과를 확인하세요.')
    print('EcoDB 스키마 호환성 확인 완료')
