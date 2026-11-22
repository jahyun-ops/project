"""Fill nearest original year, then optionally import into emission_factors."""
import argparse, csv, json
from decimal import Decimal
from pathlib import Path
from db import connection
ROOT = Path(__file__).resolve().parents[1]
MAPPING = {'E1':'electricity','C5':'city_gas','C2':'butane','B3':'diesel','B1':'gasoline'}
FIELDS = ['energy_code','energy_source','factor_year','factor_value','source_year','is_imputed','input_unit','output_unit']

def fill(path, units=None):
    units = units or {}
    originals = {}
    with open(path, encoding='utf-8-sig', newline='') as f:
        for r in csv.DictReader(f):
            code=r['에너지원코드'].strip(); year=int(r['대상연도']); raw=r['탄소배출계수'].strip()
            if code not in MAPPING: raise ValueError('Unknown energy code: '+code)
            if not raw: continue
            value=Decimal(raw)
            if not value.is_finite() or value<0: raise ValueError('Invalid factor')
            if (code,year) in originals: raise ValueError('Duplicate source year/code')
            originals[code,year]=raw
    result=[]
    for code,energy in MAPPING.items():
        available=[y for c,y in originals if c==code]
        if not available: raise ValueError('No source values: '+code)
        u=units.get(energy,{})
        for year in range(2014,2026):
            source=min(available,key=lambda y:(abs(y-year),y))
            result.append(dict(energy_code=code,energy_source=energy,factor_year=year,
                factor_value=originals[code,source],source_year=source,is_imputed=int(source!=year),
                input_unit=u.get('input_unit') or 'UNCONFIRMED',output_unit=u.get('output_unit') or 'UNCONFIRMED'))
    return result

def save(rows):
    # C2 is butane, not heat. Explicit SQL migration must be run first.
    sql="""INSERT INTO emission_factors
      (energy_source,factor_year,factor_value,input_unit,output_unit,reference_source)
      VALUES (%s,%s,%s,%s,%s,%s)
      ON DUPLICATE KEY UPDATE factor_value=%s,reference_source=%s"""
    with connection() as conn:
        cur=conn.cursor()
        try:
            for r in rows:
                ref=json.dumps({'dataset':'uploaded_carbon_factors','energy_code':r['energy_code'],
                    'source_year':r['source_year'],'is_imputed':bool(r['is_imputed']),
                    'method':'nearest_original_year_previous_on_tie','units_confirmed':
                    'UNCONFIRMED' not in (r['input_unit'],r['output_unit'])},ensure_ascii=False)
                # execute per row avoids connector executemany UPDATE placeholder issue.
                cur.execute(sql,(r['energy_source'],r['factor_year'],Decimal(r['factor_value']),
                    r['input_unit'],r['output_unit'],ref,Decimal(r['factor_value']),ref))
                if 'UNCONFIRMED' not in (r['input_unit'],r['output_unit']):
                    cur.execute("""DELETE FROM emission_factors WHERE energy_source=%s AND factor_year=%s
                      AND input_unit='UNCONFIRMED' AND output_unit='UNCONFIRMED'
                      AND JSON_VALID(reference_source)
                      AND JSON_UNQUOTE(JSON_EXTRACT(reference_source,'$.dataset'))='uploaded_carbon_factors'""",
                      (r['energy_source'],r['factor_year']))
        finally: cur.close()

def main():
    a=argparse.ArgumentParser();a.add_argument('--input',type=Path,default=ROOT/'data/factors_original.csv')
    a.add_argument('--units',type=Path);a.add_argument('--apply',action='store_true');args=a.parse_args()
    units=json.loads(args.units.read_text(encoding='utf-8')) if args.units else {}
    rows=fill(args.input,units)
    with open(ROOT/'data/factors_2014_2025.csv','w',encoding='utf-8-sig',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=FIELDS);writer.writeheader();writer.writerows(rows)
    print(f"총 {len(rows)}건, 보완 {sum(r['is_imputed'] for r in rows)}건")
    if args.apply: save(rows);print('emission_factors 저장 완료')
    else: print('CSV 생성 완료. DB 저장은 --apply 옵션을 사용하세요.')
if __name__=='__main__':main()
