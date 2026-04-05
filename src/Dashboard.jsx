import React, { useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid } from 'recharts';
import { Leaf, Upload, Save, Building2, BarChart3, ChevronRight, Info } from 'lucide-react';

export default function Dashboard() {
  const [formData, setFormData] = useState({
    company: '', industry: '', amount: ''
  });

  const mockData = [
    { name: '우리 기업', emission: 380, color: '#059669' },
    { name: '산업 평균', emission: 520, color: '#D1FAE5' },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-8 animate-in fade-in duration-700">
      
      {/* 1. 상단 섹션: 환영 문구 및 요약 */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-emerald-600 mb-2">
            <Leaf size={20} className="fill-emerald-600" />
            <span className="font-bold tracking-wider text-sm">CARBON ANALYTICS OS</span>
          </div>
          <h1 className="text-4xl font-black text-slate-900 tracking-tight">
            에너지 데이터 <span className="text-emerald-600">대시보드</span>
          </h1>
        </div>
        <div className="flex items-center gap-2 text-slate-500 text-sm bg-white px-4 py-2 rounded-full shadow-sm border border-slate-100">
          <Info size={16} />
          <span>마지막 업데이트: 2026. 04. 01</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        
        {/* 2. 데이터 입력 카드 (왼쪽 4칸) */}
        <div className="lg:col-span-4 bg-white p-8 rounded-[2rem] shadow-xl shadow-slate-200/50 border border-slate-50">
          <div className="flex items-center justify-between mb-8">
            <h2 className="text-xl font-bold text-slate-800">데이터 입력</h2>
            <div className="p-2 bg-emerald-50 rounded-lg">
              <Upload className="text-emerald-600" size={20} />
            </div>
          </div>
          
          <div className="space-y-6">
            <div className="group">
              <label className="block text-xs font-bold text-slate-400 mb-2 ml-1 uppercase tracking-widest">Company Information</label>
              <input className="w-full p-4 bg-slate-50 border-2 border-transparent rounded-2xl focus:border-emerald-500 focus:bg-white outline-none transition-all text-slate-700 placeholder:text-slate-300" placeholder="기업명을 입력하세요" />
            </div>
            
            <div className="group">
              <label className="block text-xs font-bold text-slate-400 mb-2 ml-1 uppercase tracking-widest">Industry Category</label>
              <select className="w-full p-4 bg-slate-50 border-2 border-transparent rounded-2xl focus:border-emerald-500 focus:bg-white outline-none transition-all text-slate-700">
                <option>제조업</option>
                <option>IT/소프트웨어</option>
                <option>서비스업</option>
              </select>
            </div>

            <div className="group">
              <label className="block text-xs font-bold text-slate-400 mb-2 ml-1 uppercase tracking-widest">Power Usage (kWh)</label>
              <div className="relative">
                <input type="number" className="w-full p-4 bg-slate-50 border-2 border-transparent rounded-2xl focus:border-emerald-500 focus:bg-white outline-none transition-all text-slate-700 font-bold text-lg" placeholder="0" />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 font-medium">kWh</span>
              </div>
            </div>

            <button className="w-full bg-slate-900 hover:bg-emerald-600 text-white font-bold py-5 rounded-2xl transition-all duration-300 flex items-center justify-center gap-3 group">
              <Save size={20} />
              저장 및 분석하기
              <ChevronRight size={18} className="group-hover:translate-x-1 transition-transform" />
            </button>
          </div>
        </div>

        {/* 3. 시각화 대시보드 카드 (오른쪽 8칸) */}
        <div className="lg:col-span-8 bg-white p-8 rounded-[2rem] shadow-xl shadow-slate-200/50 border border-slate-50 flex flex-col">
          <div className="flex items-center justify-between mb-10">
            <div>
              <h2 className="text-xl font-bold text-slate-800">벤치마크 분석</h2>
              <p className="text-slate-400 text-sm mt-1">동일 업종 평균 대비 우리 기업의 배출량 수준</p>
            </div>
            <div className="p-3 bg-slate-50 rounded-2xl">
              <BarChart3 className="text-slate-400" size={24} />
            </div>
          </div>
          
          <div className="flex-1 min-h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mockData} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                <XAxis 
                  dataKey="name" 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{fill: '#64748B', fontSize: 14, fontWeight: 600}} 
                  dy={10}
                />
                <YAxis hide />
                <Tooltip 
                  cursor={{fill: '#F8FAFC'}} 
                  contentStyle={{borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)'}}
                />
                <Bar dataKey="emission" radius={[12, 12, 12, 12]} barSize={60}>
                  {mockData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-8 flex items-center gap-6 p-6 bg-emerald-50/50 rounded-[1.5rem] border border-emerald-100/50">
            <div className="w-12 h-12 bg-emerald-100 rounded-full flex items-center justify-center text-emerald-600 flex-shrink-0">
              <Building2 size={24} />
            </div>
            <div>
              <p className="text-slate-600 text-sm leading-relaxed">
                현재 우리 기업은 산업 평균보다 <strong className="text-emerald-700">27% 더 효율적</strong>으로 운영되고 있습니다.
                <br />
                <span className="text-emerald-600/70 font-medium text-xs">최근 3개월간 꾸준한 감소세를 보이고 있습니다.</span>
              </p>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}