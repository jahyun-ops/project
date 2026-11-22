import csv, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from contextlib import contextmanager
from data_scripts.carbon_factor import fill, ROOT

class FactorTests(unittest.TestCase):
    def test_original_and_fill(self):
        rows=fill(ROOT/'data/factors_original.csv')
        self.assertEqual(len(rows),60);self.assertEqual(sum(r['is_imputed'] for r in rows),25)
        with open(ROOT/'data/factors_original.csv',encoding='utf-8-sig') as source:
            originals={(r['에너지원코드'],int(r['대상연도'])):r['탄소배출계수'] for r in csv.DictReader(source)}
        for r in rows:
            self.assertEqual(r['factor_value'],originals[r['energy_code'],r['source_year']])
            self.assertEqual(r['input_unit'],'UNCONFIRMED')
            if r['factor_year']<2019:self.assertEqual(r['source_year'],2019)
        self.assertEqual({r['energy_source'] for r in rows if r['energy_code']=='C2'},{'butane'})
    def test_tie(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/'f.csv'
            path.write_text('대상연도,에너지원코드,탄소배출계수\n'+''.join(f'{y},{c},{v}\n' for c in ['E1','C5','C2','B3','B1'] for y,v in [(2019,1),(2021,2)]),encoding='utf-8')
            self.assertTrue(all(r['source_year']==2019 for r in fill(path) if r['factor_year']==2020))
    def test_import_parameters(self):
        from data_scripts import carbon_factor as f
        calls=[]
        class Cur:
            def execute(self,sql,args):
                self_count=sql.count('%s');assert self_count==len(args);calls.append(args)
            def close(self):pass
        class Conn:
            def cursor(self):return Cur()
        @contextmanager
        def connect():yield Conn()
        with patch.object(f,'connection',connect):f.save(fill(ROOT/'data/factors_original.csv'))
        self.assertEqual(len(calls),60)

class ApiTests(unittest.TestCase):
    def test_save_three_forecasts(self):
        from app import main as m
        calls=[]
        class Cur:
            lastrowid=7
            def execute(self,sql,args):
                assert sql.count('%s')==len(args);calls.append((sql,args))
            def executemany(self,sql,rows):
                assert len(rows)==3
                for row in rows:assert sql.count('%s')==len(row)
                calls.append((sql,rows))
            def close(self):pass
        class Conn:
            def cursor(self):return Cur()
        @contextmanager
        def connect():yield Conn()
        result={'base_month':'2024-12','model_version':'test','weather_method':'historical_average',
            'predictions':[{'horizon':i,'target_month':f'2025-0{i}','predicted_emission':1.0} for i in [1,2,3]]}
        with patch.object(m,'connection',connect),patch.object(m,'company_history',return_value=({'company_name':'test','station_id':108},[{'month':'2024-12'}])),patch.object(m.predict,'forecast',return_value=result):
            out=m.forecast_company(m.PredictRequest(company_id=1))
        self.assertEqual(out['run_id'],7);self.assertEqual(len(calls),2)
    def test_missing_months(self):
        from app.predict import requirements,Request
        r=requirements(Request(company_name='test',station_id=108,monthly=[{'month':'2024-12'}]))
        self.assertFalse(r['ready']);self.assertEqual(r['target_months'],['2025-01','2025-02','2025-03'])
        self.assertEqual(len(r['missing']),9)

class TransactionTests(unittest.TestCase):
    def test_rollback_on_failure(self):
        import db
        from unittest.mock import MagicMock
        conn=MagicMock()
        with patch.dict('os.environ',{'DB_PASSWORD':'test'}),patch('mysql.connector.connect',return_value=conn):
            with self.assertRaises(RuntimeError):
                with db.connection():raise RuntimeError('simulated result insert failure')
        conn.rollback.assert_called_once();conn.commit.assert_not_called();conn.close.assert_called_once()
    def test_weather_shapes(self):
        from data_scripts.weather_data import extract
        item={'stnid':'108','stnko':'서울'}
        self.assertEqual(extract({'items':{'item':item}}),[item])
        self.assertEqual(extract({'items':{'item':[{'month':{'info':[item]}}]}}),[item])
        self.assertEqual(extract({'items':None}),[])

if __name__=='__main__':unittest.main()
