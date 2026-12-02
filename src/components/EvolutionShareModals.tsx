import React, { useMemo, useRef, useState } from 'react';
import { toJpeg } from 'html-to-image';
import toast from 'react-hot-toast';
import { Award, Check, Copy, Download, FileBarChart2, Share2, Trophy, X } from 'lucide-react';
import type { Athlete } from '../types';
import {
  buildExecutiveSummaryData,
  computeAdherenceAndLoadTrend,
  computeCalibratedLbx,
  computePersonalRecords,
} from '../utils/performanceInsights';
import { formatDate } from '../utils';

interface ModalBaseProps {
  athlete: Athlete;
  today: string;
  onClose: () => void;
}

export function ShareEvolutionCardModal({ athlete, today, onClose }: ModalBaseProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [format, setFormat] = useState<'9:16' | '1:1'>('9:16');
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);

  const lbx = useMemo(() => computeCalibratedLbx(athlete), [athlete]);
  const records = useMemo(() => computePersonalRecords(athlete), [athlete]);
  const adherence = useMemo(() => computeAdherenceAndLoadTrend(athlete, today), [athlete, today]);

  const firstName = (athlete.name || 'Atleta').split(' ')[0];

  const handleDownload = async () => {
    if (!cardRef.current) return;
    setExporting(true);
    const toastId = toast.loading('Gerando cartão de evolução...');
    try {
      const dataUrl = await toJpeg(cardRef.current, {
        quality: 0.96,
        pixelRatio: 2,
        backgroundColor: '#090f1a',
      });
      const link = document.createElement('a');
      link.download = `Evolucao_${(athlete.name || 'Atleta').replace(/\s+/g, '_')}.jpg`;
      link.href = dataUrl;
      link.click();
      toast.success('Cartão salvo em JPEG! Pronto para postar.', { id: toastId });
    } catch {
      toast.error('Não foi possível gerar a imagem.', { id: toastId });
    } finally {
      setExporting(false);
    }
  };

  const handleCopyText = async () => {
    const lines = [
      `Evolução LB Performance · ${athlete.name}`,
      lbx.score > 0
        ? `Índice LB-X: ${lbx.score}/100 (${lbx.tierLabel})${lbx.baselineDelta !== null && lbx.baselineDelta > 0 ? ` · +${lbx.baselineDelta} pts vs. início` : ''}`
        : null,
      adherence.adherencePct !== null ? `Adesão (28 dias): ${adherence.adherencePct}% (${adherence.completed28d}/${adherence.eligible28d} treinos)` : null,
      adherence.activeStreakDays > 0 ? `Sequência ativa: ${adherence.activeStreakDays} dia(s)` : null,
      ...records.slice(0, 3).map((r) => `PR ${r.label}: ${r.bestValue}${r.improvementLabel ? ` (${r.improvementLabel})` : ''}`),
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      toast.success('Resumo copiado para compartilhar!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Não foi possível copiar o resumo.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1500] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Cartão compartilhável de evolução"
    >
      <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-lg w-full p-4 sm:p-6 space-y-5 shadow-2xl my-auto max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <Share2 className="w-4 h-4 text-emerald-400" />
              Cartão de Evolução (Stories / WhatsApp)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Compartilhe marcos reais e recordes pessoais de {firstName}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-slate-950 border border-slate-800">
            <button
              type="button"
              onClick={() => setFormat('9:16')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                format === '9:16' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Stories (9:16)
            </button>
            <button
              type="button"
              onClick={() => setFormat('1:1')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                format === '1:1' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Quadrado (1:1)
            </button>
          </div>
        </div>

        <div className="flex justify-center">
          <div
            id="lb-share-evolution-card"
            ref={cardRef}
            className={`w-full ${
              format === '9:16' ? 'max-w-[320px] min-h-[480px]' : 'max-w-[380px] min-h-[380px]'
            } rounded-3xl border border-emerald-500/30 bg-gradient-to-b from-[#0f1c2e] via-[#0b1320] to-[#081512] p-6 flex flex-col justify-between text-white shadow-2xl`}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.25em] text-emerald-400">
                  LB Performance
                </p>
                <h4 className="text-lg font-black tracking-tight mt-0.5">{athlete.name}</h4>
                <p className="text-xs text-slate-300">
                  {athlete.modality || 'Preparação Física'} · {formatDate(today)}
                </p>
              </div>
              {lbx.score > 0 && (
                <div className="text-right">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">LB-X</span>
                  <span className="text-3xl font-black tabular-nums text-emerald-400">{lbx.score}</span>
                  <span className="text-xs text-slate-400">/100</span>
                </div>
              )}
            </div>

            <div className="space-y-4 my-4">
              {lbx.baselineDelta !== null && lbx.baselineDelta > 0 && (
                <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/30 px-4 py-3">
                  <p className="text-xs font-bold text-emerald-300">Evolução Acumulada</p>
                  <p className="text-xl font-black tabular-nums text-white mt-0.5">
                    +{lbx.baselineDelta} pts no Índice LB-X
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5">{lbx.categoryLabel}</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Adesão (28d)</p>
                  <p className="text-xl font-black tabular-nums mt-1">
                    {adherence.adherencePct !== null ? `${adherence.adherencePct}%` : '—'}
                  </p>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {adherence.completed28d} de {adherence.eligible28d} treinos
                  </p>
                </div>
                <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Consistência</p>
                  <p className="text-xl font-black tabular-nums mt-1">
                    {adherence.activeStreakDays > 0 ? `${adherence.activeStreakDays}d` : '—'}
                  </p>
                  <p className="text-[11px] text-slate-400">Sequência ativa</p>
                </div>
              </div>

              {records.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-white/10">
                  <p className="text-[10px] font-black uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5" />
                    Recordes Pessoais
                  </p>
                  <div className="space-y-1.5">
                    {records.slice(0, 3).map((rec) => (
                      <div key={rec.id} className="flex items-center justify-between text-xs gap-2">
                        <span className="text-slate-300 truncate">{rec.label}</span>
                        <span className="font-black tabular-nums text-white shrink-0">
                          {rec.bestValue}
                          {rec.improvementLabel ? ` · ${rec.improvementLabel}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-white/10 flex items-center justify-between text-[10px] text-slate-400">
              <span>Ciência do Esporte & Performance</span>
              <span className="font-bold text-emerald-400">Método LB</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={exporting}
            onClick={handleDownload}
            className="flex-1 min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs px-4 py-2.5 inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Gerando...' : 'Baixar Cartão (JPEG)'}
          </button>
          <button
            type="button"
            onClick={handleCopyText}
            className="min-h-11 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs px-4 py-2.5 inline-flex items-center justify-center gap-2 transition-colors"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copiado' : 'Copiar texto'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ExecutiveEvolutionModal({ athlete, today, onClose }: ModalBaseProps) {
  const reportRef = useRef<HTMLDivElement>(null);
  const [periodDays, setPeriodDays] = useState<30 | 90>(90);
  const [exporting, setExporting] = useState(false);

  const summary = useMemo(
    () => buildExecutiveSummaryData(athlete, today, periodDays),
    [athlete, today, periodDays],
  );

  const handleDownload = async () => {
    if (!reportRef.current) return;
    setExporting(true);
    const toastId = toast.loading('Gerando Resumo Executivo...');
    try {
      const dataUrl = await toJpeg(reportRef.current, {
        quality: 0.96,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
      });
      const link = document.createElement('a');
      link.download = `Resumo_Executivo_${periodDays}d_${(athlete.name || 'Atleta').replace(/\s+/g, '_')}.jpg`;
      link.href = dataUrl;
      link.click();
      toast.success('Resumo Executivo exportado em JPEG!', { id: toastId });
    } catch {
      toast.error('Erro ao exportar resumo executivo.', { id: toastId });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1500] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Resumo executivo de evolução"
    >
      <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-3xl w-full p-4 sm:p-6 space-y-5 shadow-2xl my-auto max-h-[92vh] overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <FileBarChart2 className="w-4 h-4 text-emerald-400" />
              Resumo Executivo de Evolução ({periodDays} dias)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Visão consolidada em 1 página para acompanhamento de pais, clubes ou renovação de consultoria.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex p-1 rounded-xl bg-slate-950 border border-slate-800">
              {([30, 90] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setPeriodDays(days)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    periodDays === days ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {days} dias
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable / Exportable 1-Page Executive Sheet */}
        <div
          ref={reportRef}
          className="bg-white text-slate-900 rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6"
        >
          <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-emerald-700 pb-4">
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald-700">
                LB Performance · Relatório Executivo ({periodDays} dias)
              </p>
              <h4 className="text-2xl font-black text-slate-900 mt-1">{athlete.name}</h4>
              <p className="text-xs text-slate-600 mt-0.5">
                {athlete.modality || 'Preparação Física'} · {summary.lbx.categoryLabel} · Emitido em {formatDate(today)}
              </p>
            </div>
            <div className="text-right">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Performance LB-X
              </span>
              <span className="text-3xl font-black tabular-nums text-emerald-700">
                {summary.lbx.score > 0 ? `${summary.lbx.score}/100` : '—'}
              </span>
              {summary.lbx.baselineDelta !== null && (
                <span className="block text-xs font-bold text-slate-700 tabular-nums">
                  {summary.lbx.baselineDelta > 0 ? `+${summary.lbx.baselineDelta}` : summary.lbx.baselineDelta} pts vs. 1ª avaliação
                </span>
              )}
            </div>
          </header>

          {/* 4 KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-[11px] font-bold text-slate-500">Adesão ao Plano</p>
              <p className="text-2xl font-black tabular-nums text-slate-900 mt-1">
                {summary.adherencePct !== null ? `${summary.adherencePct}%` : '—'}
              </p>
              <p className="text-[11px] text-slate-600 tabular-nums">
                {summary.completedWorkouts} de {summary.plannedWorkouts} treinos
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-[11px] font-bold text-slate-500">Prontidão Média</p>
              <p className="text-2xl font-black tabular-nums text-slate-900 mt-1">
                {summary.avgReadiness !== null ? `${summary.avgReadiness}%` : '—'}
              </p>
              <p className="text-[11px] text-slate-600">Nos últimos {periodDays} dias</p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-[11px] font-bold text-slate-500">Carga Acumulada</p>
              <p className="text-2xl font-black tabular-nums text-slate-900 mt-1">
                {summary.totalLoadUa.toLocaleString('pt-BR')} UA
              </p>
              <p className="text-[11px] text-slate-600">Treinos + sessões externas</p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-[11px] font-bold text-slate-500">Simetria & I/Q</p>
              <p className="text-2xl font-black tabular-nums text-slate-900 mt-1">
                {summary.symmetry.isometric ? summary.symmetry.isometric.overallStatus : '—'}
              </p>
              <p className="text-[11px] text-slate-600">
                {summary.symmetry.isometric
                  ? `Quad ${summary.symmetry.isometric.quadAsymmetry.value}% · Isq ${summary.symmetry.isometric.hamAsymmetry.value}%`
                  : 'Sem força isométrica'}
              </p>
            </div>
          </div>

          {/* Physical Evolution + Bioimpedance + PRs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2 border-t border-slate-200">
            <div className="space-y-3">
              <h5 className="text-xs font-black uppercase tracking-wider text-slate-700">
                Evolução Física (Antes × Atual)
              </h5>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                  <span className="text-slate-600 font-medium">Força Máxima (IMTP)</span>
                  <span className="font-bold tabular-nums text-slate-900">
                    {summary.imtpEvolution
                      ? `${summary.imtpEvolution.first.toFixed(1)} → ${summary.imtpEvolution.latest.toFixed(1)} kgf (${summary.imtpEvolution.delta >= 0 ? '+' : ''}${summary.imtpEvolution.delta.toFixed(1)})`
                      : summary.lbx.force?.peakForceKgf
                      ? `${summary.lbx.force.peakForceKgf.toFixed(1)} kgf (1ª avaliação)`
                      : 'Sem avaliação'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                  <span className="text-slate-600 font-medium">Salto Vertical (CMJ)</span>
                  <span className="font-bold tabular-nums text-slate-900">
                    {summary.cmjEvolution
                      ? `${summary.cmjEvolution.first.toFixed(1)} → ${summary.cmjEvolution.latest.toFixed(1)} cm (${summary.cmjEvolution.delta >= 0 ? '+' : ''}${summary.cmjEvolution.delta.toFixed(1)})`
                      : summary.lbx.cmj
                      ? `${summary.lbx.cmj.value.toFixed(1)} cm (1ª avaliação)`
                      : 'Sem avaliação'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                  <span className="text-slate-600 font-medium">Composição Corporal</span>
                  <span className="font-bold tabular-nums text-slate-900">
                    {summary.symmetry.bioimpedance
                      ? [
                          summary.symmetry.bioimpedance.fatPercentage !== null
                            ? `${summary.symmetry.bioimpedance.fatPercentage}% Gord.`
                            : null,
                          summary.symmetry.bioimpedance.muscleMass !== null
                            ? `${summary.symmetry.bioimpedance.muscleMass} kg Músc.`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Registrada'
                      : 'Sem bioimpedância'}
                  </span>
                </div>
                {summary.symmetry.isometric && (
                  <div className="flex justify-between items-center py-1.5">
                    <span className="text-slate-600 font-medium">Relação I/Q (Dir. / Esq.)</span>
                    <span className="font-bold tabular-nums text-slate-900">
                      {summary.symmetry.isometric.iqRight.ratio}% ({summary.symmetry.isometric.iqRight.status}) ·{' '}
                      {summary.symmetry.isometric.iqLeft.ratio}% ({summary.symmetry.isometric.iqLeft.status})
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <h5 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-emerald-700" />
                Recordes Pessoais & Objetivo
              </h5>
              {summary.records.length > 0 ? (
                <ul className="space-y-2 text-xs">
                  {summary.records.map((rec) => (
                    <li key={rec.id} className="flex justify-between items-center py-1 border-b border-slate-100">
                      <span className="text-slate-600">{rec.label}</span>
                      <span className="font-bold tabular-nums text-slate-900">
                        {rec.bestValue} ({rec.date})
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">Recordes serão destacados a partir das avaliações físicas.</p>
              )}
              {athlete.goal && (
                <p className="text-xs text-slate-600 pt-1">
                  <strong className="text-slate-800">Objetivo ativo:</strong> {athlete.goal}
                </p>
              )}
              {summary.goalProgress.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {summary.goalProgress.map((gp) => (
                    <div key={gp.id} className="flex items-center justify-between text-[11px] gap-2">
                      <span className="text-slate-600">{gp.label}</span>
                      <span className="font-bold tabular-nums text-slate-900">
                        {gp.currentDisplay} / Alvo: {gp.targetDisplay} ({gp.progressPct}%)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs px-4 py-2.5 transition-colors"
          >
            Fechar
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleDownload}
            className="min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs px-5 py-2.5 inline-flex items-center gap-2 transition-colors disabled:opacity-60"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Gerando...' : 'Baixar Resumo Executivo (JPEG)'}
          </button>
        </div>
      </div>
    </div>
  );
}
