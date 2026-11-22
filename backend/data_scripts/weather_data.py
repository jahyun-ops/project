import argparse, os, math
from datetime import date
from urllib.parse import unquote
import requests
from db import connection

def number(v):
    try:
        x=float(v);return x if math.isfinite(x) and x>-99 else None
    except (TypeError,ValueError):return None

def extract(body):
    items=body.get('items') or {}
    items=items.get('item',[]) if isinstance(items,dict) else items
    if isinstance(items,dict):items=[items]
    result=[]
    for item in items or []:
        if 'stnid' in item:result.append(item)
        else:
            months=item.get('month') or {}
            for m in months if isinstance(months,list) else [months]:
                info=m.get('info') or []
                result.extend([info] if isinstance(info,dict) else info)
    return result

def collect(year,month,key):
    result=[];seen=set();page=1
    while True:
        r=requests.get('https://apis.data.go.kr/1360000/SfcMtlyInfoService/getMmSumry',params={
            'serviceKey':unquote(key),'numOfRows':999,'pageNo':page,'dataType':'JSON','year':str(year),'month':f'{month:02}'},timeout=30)
        if r.status_code!=200:raise RuntimeError('HTTP error')
        data=r.json()['response'];code=str(data['header'].get('resultCode'))
        if code in ('03','3'):break
        if code not in ('00','0'):raise RuntimeError('API error')
        body=data.get('body') or {};rows=extract(body)
        for it in rows:
            sid=int(it['stnid'])
            if sid in seen:continue
            seen.add(sid);hm=number(it.get('avghm'))
            if hm is not None and not 0<=hm<=100:hm=None
            result.append((sid,date(year,month,1),it['stnko'],number(it.get('taavg')),number(it.get('avgtamax')),number(it.get('avgtamin')),hm))
        if not rows or page*999>=int(body.get('totalCount') or len(rows)):break
        page+=1
    return result

def save(rows):
    with connection() as conn:
        cur=conn.cursor()
        try:
            for r in rows:
                cur.execute('''INSERT INTO weather_monthly(station_id,weather_month,station_name,avg_temp,avg_max_temp,avg_min_temp,avg_humidity)
                    VALUES(%s,%s,%s,%s,%s,%s,%s) ON DUPLICATE KEY UPDATE station_name=%s,avg_temp=%s,
                    avg_max_temp=%s,avg_min_temp=%s,avg_humidity=%s,fetched_at=CURRENT_TIMESTAMP''',(*r,*r[2:]))
        finally:cur.close()

def main():
    p=argparse.ArgumentParser();p.add_argument('--start',required=True);p.add_argument('--end',required=True);a=p.parse_args()
    current=date.fromisoformat(a.start+'-01');end=date.fromisoformat(a.end+'-01')
    if current>end:p.error('start must be <= end')
    key=os.environ['KMA_SERVICE_KEY']
    while current<=end:
        try:
            rows=collect(current.year,current.month,key)
            if rows:save(rows)
            print(current.strftime('%Y-%m'),len(rows),'건 저장')
        except Exception as e:
            print(current.strftime('%Y-%m'),'실패:',type(e).__name__);raise SystemExit(1) from None
        current=date(current.year+current.month//12,current.month%12+1,1)
if __name__=='__main__':main()
