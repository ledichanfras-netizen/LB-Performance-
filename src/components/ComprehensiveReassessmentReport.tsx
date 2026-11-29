import React, { useRef, forwardRef } from 'react';
import ReportSheet from './ReportSheet';
import { ReportHeader, ReportFooter } from './DynamicReportEngine';
import { generateComprehensiveReassessmentReport, type IsometricSideMetric } from '../utils/comprehensiveReassessment';
import { formatExactMetric } from '../utils/chartMetricFormat';
import { toReportJpeg } from '../utils/reportLayout';
import { toast } from 'react-hot-toast';
import type { Athlete } from '../types';
import { Sparkles, CheckCircle2, AlertTriangle, TrendingUp, ShieldCheck, Printer, Download, X } from 'lucide-react';

type Props = {
  athlete: Athlete;
  onClose?: () => void;
};

const ComprehensiveReassessmentReport = forwardRef<HTMLDivElement, Props>(function ComprehensiveReassessmentReport({ athlete, onClose }, ref) {
  const report = generateComprehensiveReassessmentReport(athlete);
  const localRef = useRef<HTMLDivElement>(null);
  const reportRef = (ref as React.RefObject<HTMLDivElement>) || localRef;

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadJpeg = async () => {
    if (!reportRef.current) return;
    const tId = toast.loading('Gerando imagem A4 do Relatório Geral...');
    try {
      const page = reportRef.current.querySelector('.report-page') as HTMLElement | null;
      if (!page) {
        toast.error('Página do relatório não encontrada.', { id: tId });
        return;
      }
      const dataUrl = await toReportJpeg(page);
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const athleteSlug = (athlete.name || 'atleta').toLowerCase().replace(/\s+/g, '-');
      const link = document.createElement('a');
      link.download = `relatorio-geral-reavaliacoes-${athleteSlug}.jpg`;
      link.href = blobUrl;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);
      }, 1500);
      toast.success('Relatório Geral baixado em JPEG!', { id: tId });
    } catch (e) {
      console.error(e);
      toast.error('Erro ao baixar imagem do Relatório Geral.', { id: tId });
    }
  };

  return (
    <div className="fixed inset-0 z-[1100] flex items-start justify-center bg-slate-900/95 backdrop-blur-xl overflow-y-auto p-0 md:p-4 no-scrollbar report-modal">
      <div className="max-w-5xl w-full mx-auto md:my-10 h-full md:h-auto font-sans">
        {/* Barra Superior Flutuante de Ações Rápidas (Padrão LB) */}
        <div className="sticky top-2 z-50 mb-4 mx-2 md:mx-0 bg-slate-900/95 backdrop-blur-md border border-slate-800 p-3 rounded-2xl shadow-2xl flex flex-wrap items-center justify-between gap-3 text-white no-print">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#39FF14] animate-pulse shrink-0" />
            <div>
              <span className="text-xs font-black uppercase tracking-wider text-slate-100 block leading-tight">
                Relatório Geral de Reavaliações • {report.athleteName}
              </span>
              <span className="text-[9.5px] font-bold text-slate-400 uppercase">
                1 Página A4 • Visão Consolidada, Prós &amp; Contras ({report.totalAssessmentsCount} registros)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadJpeg}
              className="flex items-center gap-1.5 bg-[#39FF14] hover:bg-[#32e010] text-slate-950 px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider active:scale-95 transition-all shadow-md cursor-pointer"
              title="Baixar Relatório Geral em JPEG"
            >
              <Download size={14} />
              <span>Baixar JPEG</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white px-3 py-2 rounded-xl text-xs font-bold uppercase tracking-wider active:scale-95 transition-all border border-slate-700 cursor-pointer"
              title="Imprimir ou Salvar em PDF"
            >
              <Printer size={14} />
              <span>PDF</span>
            </button>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="flex items-center gap-1 bg-slate-800/90 hover:bg-red-500/20 hover:text-red-400 text-slate-300 p-2 rounded-xl active:scale-95 transition-all border border-slate-700 cursor-pointer ml-1"
                title="Fechar"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        {/* Printable/exportable A4 container */}
        <div ref={reportRef} className="print-container bg-slate-100/10 md:bg-transparent">
          <ReportSheet
            header={
              <ReportHeader
                title="Relatório Geral de Reavaliações"
                subTitle="Síntese Integrada de Capacidades Físicas, Prós, Contras e Diretrizes"
                athlete={athlete}
                date={report.generatedAt}
                extraStats={[
                  { label: 'Modalidade', value: report.modality },
                  { label: 'Avaliações', value: `${report.totalAssessmentsCount} registros` },
                  { label: 'Capacidades', value: `${report.items.length} áreas` },
                ]}
              />
            }
            footer={
              <ReportFooter pageNumber={1} totalPages={1} />
            }
          >
            <div className="space-y-4 font-sans">
              {/* PRÓS E CONTRAS */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* Prós / Pontos Fortes */}
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3.5 shadow-sm">
                  <div className="flex items-center gap-2 mb-2.5">
                    <div className="p-1.5 rounded-lg bg-emerald-600 text-white shadow-sm">
                      <CheckCircle2 size={14} />
                    </div>
                    <div>
                      <h3 className="text-[11px] font-black text-emerald-900 uppercase tracking-wider">Prós &amp; Pontos de Destaque</h3>
                      <p className="text-[8.5px] text-emerald-700 font-bold">Evoluções favoráveis consolidadas</p>
                    </div>
                  </div>
                  <ul className="space-y-1.5 text-[9.5px] text-emerald-950">
                    {report.executiveSummary.pros.map((pro, idx) => (
                      <li key={idx} className="flex items-start gap-2 bg-white/90 p-2 rounded-xl border border-emerald-100">
                        <span className="font-black text-emerald-700 shrink-0 tabular-nums">0{idx + 1}.</span>
                        <span className="leading-snug font-semibold">{pro}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Contras / Pontos de Atenção */}
                <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 shadow-sm">
                  <div className="flex items-center gap-2 mb-2.5">
                    <div className="p-1.5 rounded-lg bg-amber-600 text-white shadow-sm">
                      <AlertTriangle size={14} />
                    </div>
                    <div>
                      <h3 className="text-[11px] font-black text-amber-900 uppercase tracking-wider">Contras &amp; Pontos de Atenção</h3>
                      <p className="text-[8.5px] text-amber-700 font-bold">Oscilações e alertas de carga</p>
                    </div>
                  </div>
                  <ul className="space-y-1.5 text-[9.5px] text-amber-950">
                    {report.executiveSummary.cons.map((con, idx) => (
                      <li key={idx} className="flex items-start gap-2 bg-white/90 p-2 rounded-xl border border-amber-100">
                        <span className="font-black text-amber-700 shrink-0 tabular-nums">0{idx + 1}.</span>
                        <span className="leading-snug font-semibold">{con}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* QUADRO RESUMO DE CAPACIDADES AVALIADAS */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-slate-100">
                  <span className="text-[10px] font-black text-slate-900 uppercase tracking-widest flex items-center gap-2">
                    <TrendingUp size={14} className="text-emerald-600" /> Panorama Detalhado por Capacidade
                  </span>
                  <span className="text-[8px] font-bold text-slate-500 uppercase tabular-nums">
                    {report.items.length} capacidade(s) monitorada(s)
                  </span>
                </div>
                {report.items.length > 0 ? (
                  <div className="divide-y divide-slate-100">
                    {report.items.map((item) => {
                      if (item.isometricDetails) {
                        const { quadriceps, hamstrings, iqRatio } = item.isometricDetails;
                        const renderSideDelta = (metric: IsometricSideMetric) => {
                          if (metric.diffKgf === null || metric.diffPercent === null) {
                            return <span className="text-[7.5px] font-bold text-slate-400">Baseline</span>;
                          }
                          const isGain = metric.diffKgf >= 0;
                          const signKgf = isGain ? '+' : '';
                          const signPct = metric.diffPercent >= 0 ? '+' : '';
                          return (
                            <span className={`text-[7.5px] font-black tabular-nums ${isGain ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {signKgf}{formatExactMetric(metric.diffKgf, 1)} kgf ({signPct}{metric.diffPercent}%)
                            </span>
                          );
                        };
                        const asymBadgeClass = (pct: number) =>
                          pct <= 10
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : pct <= 15
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-rose-50 text-rose-800 border-rose-200';
                        const iqBadgeClass = (st: string) =>
                          st === 'Ideal'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : st === 'Atenção'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-rose-50 text-rose-800 border-rose-200';

                        return (
                          <div key={item.key} className="py-2.5 first:pt-0 last:pb-0">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="text-[11px] font-black text-slate-900 uppercase">{item.title}</h4>
                                <span className={`text-[7.5px] font-black px-1.5 py-0.5 rounded uppercase border ${
                                  item.status === 'positive' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                                  item.status === 'negative' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                                  'bg-slate-100 text-slate-700 border-slate-200'
                                }`}>
                                  {item.status === 'positive' ? 'Evolução Positiva' : item.status === 'negative' ? 'Atenção / Oscilação' : 'Baseline'}
                                </span>
                              </div>
                              <div className="text-[8px] font-bold text-slate-400 tabular-nums">
                                Última: {item.latestDateFormatted}
                                {item.previousDateFormatted ? ` · Anterior: ${item.previousDateFormatted}` : ''}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
                              {/* Quadríceps D/E + Assimetria */}
                              <div className="bg-slate-50/90 border border-slate-200/80 rounded-xl p-2">
                                <div className="flex items-center justify-between gap-1 mb-1">
                                  <span className="text-[8.5px] font-black uppercase text-slate-700 tracking-wider">Quadríceps</span>
                                  <span className={`text-[7.5px] font-black px-1.5 py-0.5 rounded border tabular-nums ${asymBadgeClass(quadriceps.asymmetryPercent)}`}>
                                    Assim: {quadriceps.asymmetryPercent}% ({quadriceps.asymmetryStatus})
                                  </span>
                                </div>
                                <div className="space-y-0.5 text-[9px] tabular-nums">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-bold text-slate-600">Direito (D): <strong className="text-slate-950">{formatExactMetric(quadriceps.right.current, 1)} kgf</strong></span>
                                    {renderSideDelta(quadriceps.right)}
                                  </div>
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-bold text-slate-600">Esquerdo (E): <strong className="text-slate-950">{formatExactMetric(quadriceps.left.current, 1)} kgf</strong></span>
                                    {renderSideDelta(quadriceps.left)}
                                  </div>
                                </div>
                              </div>

                              {/* Isquiotibiais D/E + Assimetria */}
                              <div className="bg-slate-50/90 border border-slate-200/80 rounded-xl p-2">
                                <div className="flex items-center justify-between gap-1 mb-1">
                                  <span className="text-[8.5px] font-black uppercase text-slate-700 tracking-wider">Isquiotibiais</span>
                                  <span className={`text-[7.5px] font-black px-1.5 py-0.5 rounded border tabular-nums ${asymBadgeClass(hamstrings.asymmetryPercent)}`}>
                                    Assim: {hamstrings.asymmetryPercent}% ({hamstrings.asymmetryStatus})
                                  </span>
                                </div>
                                <div className="space-y-0.5 text-[9px] tabular-nums">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-bold text-slate-600">Direito (D): <strong className="text-slate-950">{formatExactMetric(hamstrings.right.current, 1)} kgf</strong></span>
                                    {renderSideDelta(hamstrings.right)}
                                  </div>
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-bold text-slate-600">Esquerdo (E): <strong className="text-slate-950">{formatExactMetric(hamstrings.left.current, 1)} kgf</strong></span>
                                    {renderSideDelta(hamstrings.left)}
                                  </div>
                                </div>
                              </div>

                              {/* Índice I/Q D & E */}
                              <div className="bg-slate-50/90 border border-slate-200/80 rounded-xl p-2">
                                <div className="flex items-center justify-between gap-1 mb-1">
                                  <span className="text-[8.5px] font-black uppercase text-slate-700 tracking-wider">Índice I/Q (Isq/Quad)</span>
                                  <span className="text-[7px] font-bold text-slate-400">Ideal 50–60%</span>
                                </div>
                                <div className="space-y-1 text-[9px] tabular-nums">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-bold text-slate-600">
                                      Direito (D): <strong className="text-slate-950">{iqRatio.rightPercent}%</strong>
                                      {iqRatio.previousRightPercent !== null && (
                                        <span className="text-[7.5px] text-slate-400 ml-1">(Ant: {iqRatio.previousRightPercent}%)</span>
                                      )}
                                    </span>
                                    <span className={`text-[7.5px] font-black px-1.5 py-0.5 rounded border ${iqBadgeClass(iqRatio.rightStatus)}`}>
                                      {iqRatio.rightStatus}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-bold text-slate-600">
                                      Esquerdo (E): <strong className="text-slate-950">{iqRatio.leftPercent}%</strong>
                                      {iqRatio.previousLeftPercent !== null && (
                                        <span className="text-[7.5px] text-slate-400 ml-1">(Ant: {iqRatio.previousLeftPercent}%)</span>
                                      )}
                                    </span>
                                    <span className={`text-[7.5px] font-black px-1.5 py-0.5 rounded border ${iqBadgeClass(iqRatio.leftStatus)}`}>
                                      {iqRatio.leftStatus}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div key={item.key} className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-[11px] font-black text-slate-900 uppercase">{item.title}</h4>
                              <span className={`text-[7.5px] font-black px-1.5 py-0.5 rounded uppercase border ${
                                item.status === 'positive' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                                item.status === 'negative' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                                'bg-slate-100 text-slate-700 border-slate-200'
                              }`}>
                                {item.status === 'positive' ? 'Evolução Positiva' : item.status === 'negative' ? 'Atenção / Oscilação' : 'Baseline'}
                              </span>
                              <span className="text-[8px] font-bold text-slate-400 tabular-nums">
                                Última: {item.latestDateFormatted}
                              </span>
                            </div>
                            <p className="text-[9px] text-slate-600 mt-0.5 leading-snug">{item.insight}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-xs font-black text-slate-950 block tabular-nums">{item.currentValueFormatted}</span>
                            <span className="text-[8px] text-slate-500 font-bold block tabular-nums">
                              Anterior: {item.previousValueFormatted ? `${item.previousValueFormatted} (${item.previousDateFormatted})` : 'Primeira'}
                              {item.deltaPercent !== null && (
                                <strong className={`ml-1 ${item.status === 'positive' ? 'text-emerald-700' : item.status === 'negative' ? 'text-amber-700' : 'text-slate-700'}`}>
                                  ({item.deltaPercent >= 0 ? `+${item.deltaPercent}%` : `${item.deltaPercent}%`})
                                </strong>
                              )}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-500 py-3">Nenhuma avaliação registrada para compor o panorama até o momento.</p>
                )}
              </div>

              {/* RECOMENDAÇÕES DA COMISSÃO TÉCNICA */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 shadow-sm">
                <div className="flex items-center gap-2 mb-2">
                  <ShieldCheck size={15} className="text-emerald-600" />
                  <h3 className="text-[10px] font-black text-slate-900 uppercase tracking-wider">Diretrizes &amp; Próximos Passos na Periodização</h3>
                </div>
                <ul className="space-y-1 text-[9.5px] text-slate-700 pl-5 list-disc">
                  {report.executiveSummary.recommendations.map((rec, idx) => (
                    <li key={idx} className="leading-snug font-semibold">{rec}</li>
                  ))}
                </ul>
              </div>
            </div>
          </ReportSheet>
        </div>

        {/* Barra Inferior de Exportação (Padrão LB) */}
        <div className="mt-8 no-print pb-24 px-4 md:px-0 font-sans select-none w-full">
          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 md:p-5 shadow-2xl flex flex-col lg:flex-row items-center justify-between gap-4">
            <div className="flex flex-col text-center lg:text-left">
              <span className="text-xs font-black uppercase tracking-wider text-white flex items-center justify-center lg:justify-start gap-2">
                <Sparkles size={14} className="text-[#39FF14]" /> Exportação do Relatório Geral
              </span>
              <p className="text-[11px] text-slate-400 mt-1 max-w-xl">
                Baixe o relatório consolidado em alta definição (JPEG) ou imprima / salve em PDF no padrão A4 oficial.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 w-full lg:w-auto">
              <button
                type="button"
                onClick={handleDownloadJpeg}
                className="flex items-center justify-center gap-2 bg-[#39FF14] hover:bg-[#32e010] text-slate-950 py-3.5 px-5 rounded-xl font-black text-xs uppercase tracking-wider active:scale-95 transition-all shadow-xl shadow-[#39FF14]/15 cursor-pointer"
              >
                <Download size={16} /> Baixar JPEG (A4)
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="flex items-center justify-center gap-2 bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-200 hover:text-white py-3.5 px-4 rounded-xl font-bold text-xs uppercase tracking-wider hover:bg-slate-800 active:scale-95 transition-all cursor-pointer"
              >
                <Printer size={16} /> Imprimir / PDF
              </button>

              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex items-center justify-center gap-2 bg-slate-900 border border-red-900/40 hover:bg-red-950/40 text-red-400 py-3.5 px-4 rounded-xl font-bold text-xs uppercase tracking-wider active:scale-95 transition-all cursor-pointer"
                >
                  <X size={16} /> Fechar
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

export default ComprehensiveReassessmentReport;
