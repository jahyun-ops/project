import React, { useRef } from 'react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';

function Report() {
  const reportRef = useRef(); // PDF로 만들 영역을 지정하기 위한 변수

  const downloadPDF = async () => {
    const element = reportRef.current;
    // 스케일을 높여 고화질 캡처
    const canvas = await html2canvas(element, { scale: 2 });
    const imgData = canvas.toDataURL('image/png');
    
    const pdf = new jsPDF('p', 'mm', 'a4');
    const imgWidth = 210; // A4 가로 세팅
    const pageHeight = 297; // A4 세로 세팅 
    const imgHeight = (canvas.height * imgWidth) / canvas.width; // 실제 전체 이미지 높이
    
    let heightLeft = imgHeight; // 남은 이미지 높이
    let position = 0; // 시작 위치
  
    // 첫 번째 페이지 추가
    pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
    heightLeft -= pageHeight;
  
    // 리포트가 한 장(297mm)보다 길면 계속 다음 페이지 추가
    while (heightLeft > 0) {
      position = heightLeft - imgHeight; // 다음 페이지가 시작될 이미지 위치 계산
      pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;
    }
  
    pdf.save("Eco-Track_Full_Report.pdf");
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* 상단 헤더 및 버튼 영역 */}
      <div className="bg-emerald-600 p-8 rounded-3xl shadow-lg text-white flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-black mb-2 flex items-center">
            <svg className="w-8 h-8 mr-3 text-emerald-200" fill="currentColor" viewBox="0 0 20 20">
              <path d="M10 12a2 2 0 100-4 2 2 0 000 4z"></path>
              <path fillRule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd"></path>
            </svg>
            AI 통합 분석 리포트
          </h2>
          <p className="text-emerald-100">기업 분석 결과 향후 3개월 맞춤형 저감 전략 제안</p>
        </div>
        
        {/* PDF 다운로드 버튼 */}
        <button 
          onClick={downloadPDF}
          className="bg-white text-emerald-600 font-bold py-3 px-6 rounded-2xl hover:bg-emerald-50 transition-colors shadow-lg flex items-center"
        >
          <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path>
          </svg>
          PDF로 내보내기
        </button>
      </div>

      {/* PDF로 캡처될 영역 (ref 설정) */}
      <div ref={reportRef} className="bg-white p-8 lg:p-12 rounded-3xl shadow-sm border border-slate-200">
        <h3 className="text-2xl font-bold text-slate-800 border-b-2 border-emerald-100 pb-2 mb-6">향후 3개월 탄소 중립 전략 제안</h3>
        
        <div className="space-y-8">
          <section>
            <h4 className="text-lg font-bold text-emerald-600 mb-2">1. 분석 요약</h4>
            <p className="text-slate-600 leading-relaxed">
              예측 결과, 동절기 에너지 사용 패턴으로 인해 향후 3개월간 탄소 배출량이 약 12% 증가할 것으로 예상됩니다. 
              특히 감지한 지난달의 이상치는 설비 노후화로 인한 전력 누수일 가능성이 높습니다.
            </p>
          </section>

          <section>
            <h4 className="text-lg font-bold text-emerald-600 mb-2">2. 핵심 저감 타겟</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                <span className="font-bold text-slate-800 block mb-1">최우선 타겟: 전력</span>
                <p className="text-sm text-slate-500">기여도 42.5% 차지. 피크 시간대 부하 조절 필수.</p>
              </div>
              
            </div>
          </section>

          <section>
            <h4 className="text-lg font-bold text-emerald-600 mb-2">3. 월별 실행 계획 (Action Plan)</h4>
            <div className="border-l-4 border-emerald-500 pl-6 space-y-4">
              <div>
                <span className="font-bold text-slate-800">1개월차: 모니터링 강화</span>
                <p className="text-sm text-slate-500">실시간 전력 모니터링 대시보드 도입 및 이상치 즉각 대응 체계 구축</p>
              </div>
              <div>
                <span className="font-bold text-slate-800">2개월차: 설비 최적화</span>
                <p className="text-sm text-slate-500">가스 보일러 연소 효율 점검 및 단열재 보수 작업 진행</p>
              </div>
              <div>
                <span className="font-bold text-slate-800">3개월차: 탄소 상쇄</span>
                <p className="text-sm text-slate-500">신재생 에너지 공급인증서(REC) 구매 및 장기 저감 로드맵 수립</p>
              </div>
            </div>
          </section>
        </div>

        {/* 리포트 하단 서명란 (전문적인 느낌 추가) */}
        <div className="mt-12 pt-8 border-t border-slate-100 flex justify-between items-center text-slate-400 text-sm">
          <span>발행일: 2026. 04. 06</span>
          <span className="font-bold text-emerald-600">ECO-TRACK AI 분석 시스템</span>
        </div>
      </div>
    </div>
  );
}

export default Report;