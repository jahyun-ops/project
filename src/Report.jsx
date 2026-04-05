import React, { useState } from 'react';
import { Sparkles, MessageSquare, Loader2, Download, Target, Lightbulb } from 'lucide-react';

export default function Report() {
  const [reductionTarget, setReductionTarget] = useState(10);
  const [aiResponse, setAiResponse] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  // AI에게 보낼 컨텍스트 
  const projectContext = {
    industry: "배전반 및 전기 자동제어반 제조업 (코드: 28123)", // [cite: 8]
    topEmissionSource: "도시가스 (기여도: 83.3%)", // 
    modelUsed: "Random Forest & Isolation Forest" // [cite: 63, 108]
  };

  const fetchAIStrategy = async () => {
    setIsLoading(true);
    
    /* 실제 구현 시: 
       const response = await fetch('/api/v1/ai/strategy', {
         method: 'POST',
         body: JSON.stringify({ target: reductionTarget, context: projectContext })
       });
    */

    // AI 응답 시뮬레이션 (LLM이 생성한 듯한 맞춤형 답변)
    setTimeout(() => {
      setAiResponse(`
        분석 결과, 귀사의 주된 배출원은 도시가스(83.3%)로 확인되었습니다. 
        목표하신 ${reductionTarget}% 감축을 위해 다음 전략을 제안합니다:
        
        1. 가스 연소 효율 최적화: 도시가스 비중이 압도적이므로, 보일러 및 가열로의 공연비 자동 제어 시스템 도입이 가장 시급합니다.
        2. 스마트 배전반 교체: 업종 특성(코드 28123)을 살려 자체 생산하는 배전반에 전력 분석 기능을 통합, 실시간 모니터링을 강화하세요.
        3. 이상치 즉각 대응: Isolation Forest 모델에서 탐지된 상위 3%의 이상 배출 패턴 발생 시 자동 알람 시스템을 구축하여 손실을 최소화해야 합니다.
      `);
      setIsLoading(false);
    }, 2000);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 p-4">
      <div className="bg-white p-8 rounded-[2.5rem] shadow-sm border border-slate-100">
        <div className="flex items-center gap-3 mb-8">
          <div className="p-3 bg-indigo-600 rounded-2xl text-white">
            <Target size={24} />
          </div>
          <div>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">AI 전략 제안 리포트</h2>
            <p className="text-slate-400 text-sm">목표 설정에 따른 AI 맞춤형 감축 로드맵</p>
          </div>
        </div>

        {/* 감축 목표 슬라이더 */}
        <div className="mb-10 bg-slate-50 p-6 rounded-3xl border border-slate-100">
          <div className="flex justify-between items-end mb-4">
            <label className="font-bold text-slate-700">목표 감축률 설정</label>
            <span className="text-3xl font-black text-indigo-600">{reductionTarget}%</span>
          </div>
          <input 
            type="range" min="5" max="30" value={reductionTarget} 
            onChange={(e) => setReductionTarget(e.target.value)}
            className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
          <div className="flex justify-between text-xs text-slate-400 mt-2 font-medium">
            <span>최소 5%</span>
            <span>최대 30%</span>
          </div>
        </div>

        {/* AI 호출 버튼 */}
        <button 
          onClick={fetchAIStrategy}
          disabled={isLoading}
          className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-bold transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-100 disabled:opacity-50"
        >
          {isLoading ? (
            <Loader2 className="animate-spin" size={20} />
          ) : (
            <Sparkles size={20} />
          )}
          {isLoading ? "전략 생성 중..." : "제미나이 AI에게 감축 전략 물어보기"}
        </button>

        {/* AI 응답 영역 */}
        {aiResponse && (
          <div className="mt-8 animate-in fade-in slide-in-from-top-4 duration-500">
            <div className="bg-indigo-50/50 rounded-3xl p-8 border border-indigo-100">
              <div className="flex items-center gap-2 text-indigo-600 mb-4 font-bold">
                <Lightbulb size={20} />
                <span>AI 분석 결과</span>
              </div>
              <div className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                {aiResponse}
              </div>
            </div>
          </div>
        )}
      </div>

      <button className="w-full py-4 bg-slate-900 text-white rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-black transition-colors">
        <Download size={20} />
        PDF 리포트 저장하기
      </button>
    </div>
  );
}