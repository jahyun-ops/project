import React, { useState } from 'react';

// 기상지역 PDF 데이터를 기반으로 한 지역-기상ID 매핑 테이블
const WEATHER_STATIONS = [
  { id: '108', name: '서울' },
  { id: '133', name: '대전' },
  { id: '101', name: '춘천' },
  { id: '119', name: '수원' },
  { id: '131', name: '청주' },
  { id: '143', name: '대구' },
  { id: '146', name: '전주' },
  { id: '156', name: '광주' },
  { id: '159', name: '부산' },
  { id: '184', name: '제주' },
  // 필요한 지역을 PDF 목록(100~99번)에서 보고 더 추가하실 수 있습니다.
];

function Dashboard() {
  const [isUploading, setIsUploading] = useState(false);
  
  // 1. 기업 정보 및 지역 정보(station_id) 상태 관리 🚀
  const [companyInfo, setCompanyInfo] = useState({
    id: '',
    name: '',
    code: '',
    station_id: '' // 기상지역 코드 추가
  });

  const [selectedFile, setSelectedFile] = useState(null);
  const [actualData, setActualData] = useState(null);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setCompanyInfo(prev => ({ ...prev, [name]: value }));
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      setSelectedFile(e.target.files[0]);
    }
  };

  // 2. 통합 전송 함수
  async function handleUpload() {
    // 유효성 검사에 station_id(지역) 누락 체크 추가 🚀
    if (!companyInfo.id || !companyInfo.name || !companyInfo.code || !companyInfo.station_id || !selectedFile) {
      alert("모든 기업 정보, 지역 선택 및 CSV 파일을 입력해 주세요!");
      return;
    }

    const formData = new FormData();
    formData.append('file', selectedFile);
    formData.append('company_id', companyInfo.id);
    formData.append('company_name', companyInfo.name);
    formData.append('industry_code', companyInfo.code);
    formData.append('station_id', companyInfo.station_id); // 백엔드로 기상 ID 전송 🚀

    try {
      setIsUploading(true);
      
      const response = await fetch('http://localhost:8000/upload-usage', {
        method: 'POST',
        body: formData 
      });

      if (!response.ok) throw new Error("서버 응답 에러");

      const result = await response.json();
      alert(`업로드 성공: ${result.message}`);
      setActualData(result.data); 
      setSelectedFile(null);
      
    } catch (error) {
      console.error("업로드 실패:", error);
      alert("서버 연결에 실패했습니다.");
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {!actualData && (
        <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">
          <h2 className="text-2xl font-bold text-slate-800 mb-2">기업 정보 및 데이터 업로드</h2>
          <p className="text-slate-500 mb-8">기업 정보를 입력하고 에너지 사용량 CSV 파일을 업로드해 주세요.</p>
          
          {/* --- 섹션 1: 기업 정보 및 지역 입력 영역 수정 🚀 --- */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-10">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">기업 ID</label>
              <input 
                type="text" name="id" value={companyInfo.id} onChange={handleInputChange}
                placeholder="예: gasgisul28123"
                className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-emerald-500 outline-none transition-all"
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">기업명</label>
              <input 
                type="text" name="name" value={companyInfo.name} onChange={handleInputChange}
                placeholder="예: 한국가스기술공사"
                className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-emerald-500 outline-none transition-all"
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">업종 코드</label>
              <input 
                type="text" name="code" value={companyInfo.code} onChange={handleInputChange}
                placeholder="예: 28123"
                className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-emerald-500 outline-none transition-all"
              />
            </div>
            {/* 지역 선택 셀렉트 박스 추가 🚀 */}
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">지역</label>
              <select
                name="station_id"
                value={companyInfo.station_id}
                onChange={handleInputChange}
                className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-emerald-500 outline-none bg-white transition-all"
              >
                <option value="">지역 선택</option>
                {WEATHER_STATIONS.map(station => (
                  <option key={station.id} value={station.id}>
                    {station.name}  {/* 🚀 여기를 이름만 나오게 수정하면 화면에는 '대전', '서울'만 깔끔하게 보입니다! */}
                    </option>
                ))}
                </select>
            </div>
          </div>

          {/* --- 섹션 2 & 3 기 존동일 --- */}
          <div className="space-y-4">
            <label className={`flex flex-col items-center justify-center w-full h-44 border-2 border-dashed rounded-2xl cursor-pointer transition-colors ${selectedFile ? 'border-emerald-500 bg-emerald-50' : 'border-slate-300 bg-slate-50 hover:bg-emerald-50'}`}>
              <div className="flex flex-col items-center justify-center pt-5 pb-6">
                {selectedFile ? (
                  <>
                    <p className="mb-2 text-sm text-emerald-700 font-bold">{selectedFile.name}</p>
                    <p className="text-xs text-emerald-600">파일 선택 완료</p>
                  </>
                ) : (
                  <p className="mb-2 text-sm text-slate-500 font-medium">CSV 파일을 선택해 주세요.</p>
                )}
              </div>
              <input id="csvFile" type="file" className="hidden" accept=".csv" onChange={handleFileChange} />
            </label>
          </div>
          
          <div className="mt-8 text-right">
            <button 
              onClick={handleUpload}
              disabled={isUploading || !selectedFile || !companyInfo.id || !companyInfo.station_id}
              className={`font-bold py-4 px-10 rounded-2xl transition-all shadow-lg ${
                isUploading || !selectedFile || !companyInfo.id || !companyInfo.station_id
                ? 'bg-slate-300 cursor-not-allowed text-slate-500 shadow-none' 
                : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/30'
              }`}
            >
              {isUploading ? "데이터 서버 전송 및 분석 중..." : "분석 시작하기"}
            </button>
          </div>
        </div>
      )}

      {/* 결과 대시보드 뷰 영역 */}
      {actualData && (
        <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200 mt-6">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-2xl font-bold text-slate-800">📊 {companyInfo.name} 분석 결과</h2>
            <button onClick={() => setActualData(null)} className="text-sm text-slate-500 hover:text-emerald-600 underline">
              다른 데이터 업로드하기
            </button>
          </div>
          <div className="h-64 bg-slate-50 rounded-xl flex items-center justify-center border border-slate-200">
            <p className="text-slate-500">총 {actualData.length}개의 데이터 분석 완료.</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default Dashboard;