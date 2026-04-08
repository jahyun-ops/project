import pandas as pd
import numpy as np
import mysql.connector
from sqlalchemy import create_engine
import matplotlib.pyplot as plt
import seaborn as sns
from scipy.stats import norm

# 1. 데이터베이스 연결 설정
# 형식: 'mysql+pymysql://사용자:비밀번호@호스트:포트/DB이름'
engine = create_engine('mysql+pymysql://root:2003@localhost:3306/CarbonDB')

def run_and_visualize_efficiency(company_id_str, industry_code, target_year, company_name):
    """
    데이터 로드, Z-Score 분석, 시계열 시각화를 한 번에 수행합니다.
    """
    
    # --- [Step 1: 데이터 로드] ---
    # 해당 기업의 전체 이력 가져오기
    df = pd.read_sql(f"SELECT * FROM Company_Usage WHERE company_id = '{company_id_str}' ORDER BY target_year, target_month", engine)
    
    if df.empty:
        print(f"오류: {company_id_str}에 해당하는 데이터가 없습니다.")
        return

    # --- [Step 2: Z-Score 및 효율 분석] ---
    # 2022년까지만 있는 통계 데이터 대응: DB 내 가용 최신 연도 조회
    max_stats_query = f"SELECT MAX(target_year) as yr FROM Industry_Emission_Stats WHERE industry_code = {industry_code}"
    max_stats_year = pd.read_sql(max_stats_query, engine).iloc[0, 0]
    stats_year = min(target_year, max_stats_year)
    
    # 통계 데이터 로드 (평균, 표준편차)
    stats_query = f"SELECT avg_emission, std_emission FROM Industry_Emission_Stats WHERE industry_code = {industry_code} AND target_year = {stats_year}"
    stats = pd.read_sql(stats_query, engine)
    
    if stats.empty:
        print(f"오류: 업종 코드 {industry_code}에 대한 {stats_year}년 통계가 없습니다.")
        return

    avg_ind = stats['avg_emission'].values[0] / 12  # 연간 -> 월간 보정
    std_ind = stats['std_emission'].values[0] / np.sqrt(12) # 변동성 보정
    
    # Z-Score 및 효율 지수 계산
    df['z_score'] = (df['total_emission'] - avg_ind) / (std_ind + 1e-9)
    df['efficiency'] = (1.0 + df['z_score']).round(2)

    # --- [Step 3: 시각화 수행] ---
    # 한글 폰트 설정 (Windows: Malgun Gothic, Mac: AppleGothic)
    plt.rcParams['font.family'] = 'Malgun Gothic'
    plt.rcParams['axes.unicode_minus'] = False

    fig, ax1 = plt.subplots(figsize=(12, 7))

    # X축 라벨 생성 (예: 2025-01)
    df['date_label'] = df['target_year'].astype(str) + '-' + df['target_month'].astype(str).str.zfill(2)

    # 1. 에너지 효율 지수 (막대 그래프)
    # 1.0보다 크면 비효율(빨강), 작으면 효율(초록)
    colors = ['#ff4d4d' if x > 1.0 else '#2ecc71' for x in df['efficiency']]
    bars = ax1.bar(df['date_label'], df['efficiency'], color=colors, alpha=0.7, label='에너지 효율 지수')
    
    # 산업 평균 기준선 (1.0)
    ax1.axhline(y=1.0, color='black', linestyle='--', linewidth=2, label=f'{stats_year}년 산업 평균 기준')

    # 2. Z-Score (우측 보조축 라인 그래프)
    ax2 = ax1.twinx()
    ax2.plot(df['date_label'], df['z_score'], color='blue', marker='o', linewidth=2, label='Z-Score (상대적 위치)')
    ax2.axhline(y=0, color='blue', linestyle=':', alpha=0.5)

    # 그래프 레이아웃 및 라벨 설정
    ax1.set_xlabel('분석 대상 기간 (연-월)')
    ax1.set_ylabel('에너지 효율 지수 (1.0 기준)', fontsize=12)
    ax2.set_ylabel('Z-Score (표준편차 단위)', fontsize=12, color='blue')
    
    plt.title(f'[{company_name}] 산업 평균 대비 에너지 효율 분석 결과\n(기준점: {stats_year}년 산업 통계)', fontsize=15, pad=20)
    
    # 범례 통합 표시
    lines1, labels1 = ax1.get_legend_handles_labels()
    lines2, labels2 = ax2.get_legend_handles_labels()
    ax1.legend(lines1 + lines2, labels1 + labels2, loc='upper left', frameon=True, shadow=True)

    # 막대 위에 효율 수치 표시
    for bar in bars:
        height = bar.get_height()
        ax1.text(bar.get_x() + bar.get_width()/2., height, f'{height}', ha='center', va='bottom', fontsize=9, fontweight='bold')

    plt.xticks(rotation=45)
    plt.grid(axis='y', linestyle='--', alpha=0.3)
    plt.tight_layout()
    plt.show()

    # 분석 결과 데이터프레임 반환 (필요 시 활용)
    return df[['date_label', 'total_emission', 'z_score', 'efficiency']]


    # 예: 기업ID, 업종코드, 현재연도, 기업이름
result = run_and_visualize_efficiency('gasgisul28123', 28123, 2020, '한국가스기술공사')
if isinstance(result, pd.DataFrame):
    print(result.tail())