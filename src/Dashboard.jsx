import React, { useState } from 'react';

function Dashboard() {
  const [isUploading, setIsUploading] = useState(false);
  
  // 1. 기업 정보 상태 관리
  const [companyInfo, setCompanyInfo] = useState({
    id: '',
    name: '',
    code: ''
  });

  // 2. 파일 상태 관리 (추가된 부분: 선택한 파일을 화면에 보여주기 위함)
  const [selectedFile, setSelectedFile] = useState(null);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setCompanyInfo(prev => ({ ...prev, [name]: value }));
  };

  // 파일 선택 시 실행되는 함수
  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      setSelectedFile(e.target.files[0]);
    }
  };

  // 3. 통합 전송 함수 (백엔드 API 호출)
  async function handleUpload() {
    // 유효성 검사: 빈 칸이 있거나 파일이 없으면 튕겨냄
    if (!companyInfo.id || !companyInfo.name || !companyInfo.code || !selectedFile) {
      alert("모든 기업 정보와 CSV 파일을 입력해 주세요!");
      return;
    }

    // 파일과 텍스트 데이터를 한 번에 보내기 위해 FormData 사용
    const formData = new FormData();
    formData.append('file', selectedFile);
    formData.append('company_id', companyInfo.id); // DB 스키마에 맞춰 키(Key) 이름 수정
    formData.append('company_name', companyInfo.name);
    formData.append('industry_code', companyInfo.code);

    try {
      setIsUploading(true);
      
      // 실제 백엔드 API 주소로 요청 (현재는 로컬 테스트용)
      const response = await fetch('http://localhost:8000/api/upload-usage', {
        method: 'POST',
        body: formData // Content-Type은 브라우저가 알아서 'multipart/form-data'로 설정해줍니다.
      });

      if (!response.ok) throw new Error("서버 응답 에러");

      const result = await response.json();
      alert(`업로드 성공: ${result.message}`);
      
      // 업로드 성공 후 입력창 초기화 (선택사항)
      setCompanyInfo({ id: '', name: '', code: '' });
      setSelectedFile(null);
      
    } catch (error) {
      console.error("업로드 실패:", error);
      alert("서버 연결에 실패했습니다. 백엔드 서버가 켜져 있는지 확인해 주세요.");
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">
        <h2 className="text-2xl font-bold text-slate-800 mb-2">기업 정보 및 데이터 업로드</h2>
        <p className="text-slate-500 mb-8">기업 정보를 입력하고 에너지 사용량 CSV 파일을 업로드해 주세요.</p>
        
        {/* --- 섹션 1: 기업 정보 입력 --- */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-10">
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
        </div>

        {/* --- 섹션 2: CSV 형식 안내 표 (그대로 유지) --- */}
        <div className="bg-slate-50 p-6 rounded-2xl border border-slate-200 mb-8">
          <h3 className="text-sm font-bold text-slate-700 mb-4 flex items-center">
            <span className="w-2 h-2 bg-emerald-500 rounded-full mr-2"></span>
            필수 CSV 칼럼 형식 (첫 줄 형식을 반드시 맞춰주세요)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-center text-sm bg-white rounded-xl shadow-sm overflow-hidden border border-slate-100">
              <thead className="bg-slate-100 text-slate-600 font-medium">
                <tr>
                  <th className="py-3 px-4 border-b border-slate-200 text-xs uppercase tracking-wider">년</th>
                  <th className="py-3 px-4 border-b border-slate-200 text-xs uppercase tracking-wider">월</th>
                  <th className="py-3 px-4 border-b border-slate-200 text-xs uppercase tracking-wider">전력</th>
                  <th className="py-3 px-4 border-b border-slate-200 text-xs uppercase tracking-wider">휘발유</th>
                  <th className="py-3 px-4 border-b border-slate-200 text-xs uppercase tracking-wider">경유</th>
                  <th className="py-3 px-4 border-b border-slate-200 text-xs uppercase tracking-wider">부탄</th>
                  <th className="py-3 px-4 border-b border-slate-200 text-xs uppercase tracking-wider">도시가스</th>
                </tr>
              </thead>
              <tbody className="text-slate-500">
                <tr>
                  <td className="py-3 px-4 border-b border-slate-100 font-medium text-slate-700">2026</td>
                  <td className="py-3 px-4 border-b border-slate-100">04</td>
                  <td className="py-3 px-4 border-b border-slate-100">15000</td>
                  <td className="py-3 px-4 border-b border-slate-100">500</td>
                  <td className="py-3 px-4 border-b border-slate-100">300</td>
                  <td className="py-3 px-4 border-b border-slate-100">50</td>
                  <td className="py-3 px-4 border-b border-slate-100">800</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* --- 섹션 3: 파일 업로드 영역 --- */}
        <div className="space-y-4">
          <label className={`flex flex-col items-center justify-center w-full h-44 border-2 border-dashed rounded-2xl cursor-pointer transition-colors ${selectedFile ? 'border-emerald-500 bg-emerald-50' : 'border-slate-300 bg-slate-50 hover:bg-emerald-50'}`}>
            <div className="flex flex-col items-center justify-center pt-5 pb-6">
              {/* 파일이 선택되었을 때와 아닐 때 보여주는 UI 다르게 처리 */}
              {selectedFile ? (
                <>
                  <svg className="w-10 h-10 mb-4 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <p className="mb-2 text-sm text-emerald-700 font-bold">{selectedFile.name}</p>
                  <p className="text-xs text-emerald-600">{(selectedFile.size / 1024).toFixed(2)} KB - 파일 선택 완료</p>
                </>
              ) : (
                <>
                  <svg className="w-10 h-10 mb-4 text-emerald-500" fill="none" viewBox="0 0 20 16">
                    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 13h3a3 3 0 0 0 0-6h-.025A5.56 5.56 0 0 0 16 6.5 5.5 5.5 0 0 0 5.207 5.021C5.137 5.017 5.071 5 5 5a4 4 0 0 0 0 8h2.167M10 15V6m0 0L8 8m2-2 2 2"/>
                  </svg>
                  <p className="mb-2 text-sm text-slate-500 font-medium">
                    <span className="font-bold text-emerald-600">CSV 파일을 선택</span>하거나 드래그 앤 드롭
                  </p>
                  <p className="text-xs text-slate-400 font-mono italic">파일명 예: (주)한국가스기술공사_에너지원별 사용실적.csv</p>
                </>
              )}
            </div>
            {/* onChange 이벤트 연결 */}
            <input id="csvFile" type="file" className="hidden" accept=".csv" onChange={handleFileChange} />
          </label>
        </div>
        
        <div className="mt-8 text-right">
          <button 
            onClick={handleUpload}
            disabled={isUploading || !selectedFile || !companyInfo.id} // 조건 충족 전에는 버튼 비활성화
            className={`font-bold py-4 px-10 rounded-2xl transition-all shadow-lg ${
              isUploading || !selectedFile || !companyInfo.id
              ? 'bg-slate-300 cursor-not-allowed text-slate-500 shadow-none' 
              : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/30'
            }`}
          >
            {isUploading ? "데이터 서버 전송 및 분석 중..." : "분석 시작하기"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default Dashboard;