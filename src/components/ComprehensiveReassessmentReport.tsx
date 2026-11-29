import React, { forwardRef } from 'react';
import ReportSheet from './ReportSheet';
import { generateComprehensiveReassessmentReport } from '../utils/comprehensiveReassessment';
import type { Athlete } from '../types';
import { Sparkles, CheckCircle2, AlertTriangle, TrendingUp, ShieldCheck, Printer } from 'lucide-react';

type Props = {
  athlete: Athlete;
  onClose?: () => void;
};

const ComprehensiveReassessmentReport = forwardRef<HTMLDivElement, Props>(function ComprehensiveReassessmentReport({ athlete, onClose }, ref) {
  const report = generateComprehensiveReassessmentReport(athlete);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-[2000] flex flex-col items-center overflow-y-auto p-4 sm:p-6">
      <div className="w-full max-w-4xl flex justify-between items-center mb-4 text-white">
        <div>
          <h2 className="text-sm font-black uppercase tracking-widest text-brand-primary">Relatório Geral de Reavaliações</h2>
          <p className="text-xs text-slate-400">{report.athleteName} · {report.modality}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handlePrint}
            className="px-4 py-2 bg-brand-primary text-slate-950 font-black text-xs uppercase rounded-xl inline-flex items-center gap-1.5 shadow-lg cursor-pointer hover:bg-brand-primary/90 transition-colors"
          >
            <Printer size={14} /> Imprimir / PDF
          </button>
          {onClose && (
            <button
              onClick={onClose}
              className="px-4 py-2 bg-slate-800 text-slate-300 font-bold text-xs uppercase rounded-xl hover:bg-slate-700 transition-colors cursor-pointer"
            >
              Fechar
            </button>
          )}
        </div>
      </div>

      <div ref={ref} className="w-full flex flex-col items-center">
        <ReportSheet
          header={
            <div className="flex justify-between items-start pb-4 border-b border-slate-200">
              <div>
                <span className="text-[8px] font-black uppercase tracking-[0.2em] text-emerald-700 block mb-1">
                  MATRIZ LB PERFORMANCE · SÍNTESE EXECUTIVA DE REAVALIAÇÕES
                </span>
                <h1 className="text-xl font-black uppercase text-slate-950 tracking-tight">
                  Relatório Geral Consolidado • {report.athleteName}
                </h1>
                <p className="text-[10px] text-slate-600 font-bold mt-0.5">
                  Modalidade: {report.modality} · Total de registros avaliativos: {report.totalAssessmentsCount} · Emitido em {report.generatedAt}
                </p>
              </div>
              <div className="text-right">
                <span className="text-[9px] font-black px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 uppercase inline-block">
                  Aprovado pelo Treinador
                </span>
              </div>
            </div>
          }
          footer={
            <div className="flex justify-between items-center pt-3 border-t border-slate-200 text-[8px] text-slate-500 font-bold uppercase">
              <span>LB Hub Performance & Analytics • Relatório Multidisciplinar</span>
              <span>Página 1 de 1</span>
            </div>
          }
        >
          <div className="space-y-6 font-sans">
            {/* PRÓS E CONTRAS */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Prós / Pontos Fortes */}
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 shadow-sm">
                <div className="flex items-center gap-2 mb-3">
                  <div className="p-1.5 rounded-lg bg-emerald-600 text-white shadow-sm">
                    <CheckCircle2 size={16} />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-emerald-900 uppercase tracking-wider">Prós & Pontos de Destaque</h3>
                    <p className="text-[9px] text-emerald-700 font-bold">Evoluções favoráveis consolidadas</p>
                  </div>
                </div>
                <ul className="space-y-2 text-[10px] text-emerald-950">
                  {report.executiveSummary.pros.map((pro, idx) => (
                    <li key={idx} className="flex items-start gap-2 bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                      <span className="font-black text-emerald-700 shrink-0">0{idx + 1}.</span>
                      <span className="leading-relaxed font-semibold">{pro}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Contras / Pontos de Atenção */}
              <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 shadow-sm">
                <div className="flex items-center gap-2 mb-3">
                  <div className="p-1.5 rounded-lg bg-amber-600 text-white shadow-sm">
                    <AlertTriangle size={16} />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-amber-900 uppercase tracking-wider">Contras & Pontos de Atenção</h3>
                    <p className="text-[9px] text-amber-700 font-bold">Oscilações e alertas de carga</p>
                  </div>
                </div>
                <ul className="space-y-2 text-[10px] text-amber-950">
                  {report.executiveSummary.cons.map((con, idx) => (
                    <li key={idx} className="flex items-start gap-2 bg-white/80 p-2.5 rounded-xl border border-amber-100">
                      <span className="font-black text-amber-700 shrink-0">0{idx + 1}.</span>
                      <span className="leading-relaxed font-semibold">{con}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* QUADRO RESUMO DE CAPACIDADES AVALIADAS */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
              <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
                <span className="text-[10px] font-black text-slate-900 uppercase tracking-widest flex items-center gap-2">
                  <TrendingUp size={15} className="text-brand-primary" /> Panorama Detalhado por Capacidade
                </span>
                <span className="text-[8px] font-bold text-slate-500 uppercase">
                  {report.items.length} capacidade(s) monitorada(s)
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {report.items.map((item) => (
                  <div key={item.key} className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-black text-slate-900 uppercase">{item.title}</h4>
                        <span className={`text-[7.5px] font-black px-1.5 py-0.5 rounded uppercase border ${
                          item.status === 'positive' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                          item.status === 'negative' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                          'bg-slate-100 text-slate-700 border-slate-200'
                        }`}>
                          {item.status === 'positive' ? 'Evolução Positiva' : item.status === 'negative' ? 'Atenção / Oscilação' : 'Baseline'}
                        </span>
                      </div>
                      <p className="text-[9px] text-slate-600 mt-1 leading-relaxed">{item.insight}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-sm font-black text-slate-950 block tabular-nums">{item.currentValueFormatted}</span>
                      <span className="text-[8px] text-slate-500 font-bold block">
                        Anterior: {item.previousValueFormatted || 'Primeira'}
                        {item.deltaPercent !== null && (
                          <strong className={`ml-1 ${item.deltaPercent >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                            ({item.deltaPercent >= 0 ? `+${item.deltaPercent}%` : `${item.deltaPercent}%`})
                          </strong>
                        )}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* RECOMENDAÇÕES DA COMISSÃO TÉCNICA */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <ShieldCheck size={16} className="text-brand-primary" />
                <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">Diretrizes & Próximos Passos na Periodização</h3>
              </div>
              <ul className="space-y-1.5 text-[10px] text-slate-700 pl-5 list-disc">
                {report.executiveSummary.recommendations.map((rec, idx) => (
                  <li key={idx} className="leading-relaxed font-semibold">{rec}</li>
                ))}
              </ul>
            </div>
          </div>
        </ReportSheet>
      </div>
    </div>
  );
});

export default ComprehensiveReassessmentReport;
