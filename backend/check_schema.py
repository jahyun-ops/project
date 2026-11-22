"""Read-only schema check against user's supplied sql.sql; no mutation."""
from db import connection

REQUIRED = {
    'companies': {'company_id','company_name','region','station_id','data_purpose'},
    'monthly_energy_usage': {'company_id','usage_month','city_gas','electricity','gasoline','diesel','heat','source'},
    'monthly_emissions': {'company_id','emission_month','emission_value','source'},
    'weather_monthly': {'station_id','weather_month','station_name','avg_temp','avg_max_temp','avg_min_temp','avg_humidity'},
    'emission_factors': {'energy_source','factor_year','factor_value','input_unit','output_unit','reference_source'},
    'forecast_runs': {'run_id','company_id','base_month','model_version','weather_method','station_id','input_snapshot','status'},
    'forecast_results': {'run_id','horizon','target_month','predicted_emission'},
}


def inspect():
    with connection() as con:
        cur = con.cursor(dictionary=True)
        try:
            cur.execute('''SELECT table_name,column_name,column_type,is_nullable,extra,data_type
                           FROM information_schema.columns
                           WHERE table_schema=DATABASE()''')
            found={}
            for row in cur.fetchall():
                # MySQL이 반환하는 컬럼명을 모두 소문자로 통일
                row = {key.lower(): value for key, value in row.items()}
                table_name = row['table_name'].lower()
                column_name = row['column_name'].lower()
                found.setdefault(table_name, {})[column_name] = row
            missing={name:sorted(cols-set(found.get(name,{}))) for name,cols in REQUIRED.items()}
            special=[]
            for table,column,needle in [('companies','company_id','auto_increment'),
                                        ('companies','data_purpose',"'service'"),
                                        ('forecast_runs','weather_method',"'historical_average'"),
                                        ('forecast_runs','status',"'completed'"),
                                        ('forecast_runs','input_snapshot','json')]:
                row=found.get(table,{}).get(column)
                if row and needle not in (row['extra'] if needle=='auto_increment' else row['column_type']).lower():
                    special.append(f'{table}.{column}: expected {needle}, actual {row["column_type"]}')
            return missing,special
        finally:
            cur.close()

if __name__=='__main__':
    missing,special=inspect()
    for table,gaps in missing.items():
        print(f'{table}: '+('OK' if not gaps else '누락: '+', '.join(gaps)))
    for issue in special:print('형식 불일치:',issue)
    if any(missing.values()) or special:
        raise SystemExit('스키마 불일치: 테이블을 삭제하지 말고 원인을 확인하세요.')
    print('실제 EcoDB 스키마 확인 완료 (조회 전용)')
