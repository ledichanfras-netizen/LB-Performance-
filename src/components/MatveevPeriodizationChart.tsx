import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Download,
  Image as ImageIcon,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { Athlete, MatveevPhaseConfig, MatveevPhaseKey, MatveevPlan } from '../types';
import { getLocalDateString } from '../utils';
import BrazilianDateInput from './BrazilianDateInput';
import {
  buildMatveevModel,
  formatBrDate,
  MATVEEV_PHASE_META,
  MATVEEV_PHASE_ORDER,
  suggestMatveevPhases,
  type MatveevRangePreset,
  type MatveevWeekPoint,
} from '../utils/matveevPeriodization';
import {
  downloadMatveevJpeg,
  renderMatveevPlanJpegDataUrl,
  shareMatveevJpeg,
  type MatveevVolumeMetric,
} from '../utils/matveevExport';

interface MatveevPeriodizationChartProps {
  athlete: Athlete;
  role: 'coach' | 'athlete';
  onSavePlan?: (plan: MatveevPlan) => Promise<void> | void;
}

const PHASE_COLOR_VAR: Record<MatveevPhaseKey, string> = {
  general: 'var(--mv-general-bar)',
  specific: 'var(--mv-specific-bar)',
  competitive: 'var(--mv-competitive-bar)',
  transition: 'var(--mv-transition-bar)',
};

const PHASE_BG_VAR: Record<MatveevPhaseKey, string> = {
  general: 'var(--mv-general-bg)',
  specific: 'var(--mv-specific-bg)',
  competitive: 'var(--mv-competitive-bg)',
  transition: 'var(--mv-transition-bg)',
};

const PHASE_TEXT_VAR: Record<MatveevPhaseKey, string> = {
  general: 'var(--mv-general-text)',
  specific: 'var(--mv-specific-text)',
  competitive: 'var(--mv-competitive-text)',
  transition: 'var(--mv-transition-text)',
};

const fmtInt = (n: number) => Math.round(n).toLocaleString('pt-BR');
const fmtRpe = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

interface PhaseBand {
  key: MatveevPhaseKey;
  x1: string;
  x2: string;
  label: string;
  weekSpan: number;
}

export const MatveevPeriodizationChart: React.FC<MatveevPeriodizationChartProps> = ({
  athlete,
  role,
  onSavePlan,
}) => {
  const todayIso = getLocalDateString();
  const [metric, setMetric] = useState<MatveevVolumeMetric>('minutes');
  const [rangePreset, setRangePreset] = useState<MatveevRangePreset>('cycle');
  const [showEditor, setShowEditor] = useState(false);
  const [draftPhases, setDraftPhases] = useState<MatveevPhaseConfig[]>([]);
  const [saving, setSaving] = useState(false);
  const [exportPreview, setExportPreview] = useState<{ dataUrl: string; fileName: string } | null>(null);
  const [sharing, setSharing] = useState(false);

  const model = useMemo(
    () => buildMatveevModel(athlete, { todayIso, range: rangePreset }),
    [
      athlete.workouts,
      athlete.externalSessions,
      athlete.matches,
      athlete.periodizationStart,
      athlete.periodizationEnd,
      athlete.matveevPlan,
      todayIso,
      rangePreset,
    ]
  );

  const chartData = useMemo(
    () =>
      model.weeks.map((w) => ({
        ...w,
        displayLabel: `${w.label}\n${w.rangeShort}`,
        volumeValue: metric === 'minutes' ? w.totalMinutes : w.totalLoad,
      })),
    [model.weeks, metric]
  );

  const bands = useMemo<PhaseBand[]>(() => {
    const out: PhaseBand[] = [];
    model.weeks.forEach((w) => {
      if (!w.phaseKey) return;
      const last = out[out.length - 1];
      if (last && last.key === w.phaseKey) {
        last.x2 = w.label;
        last.weekSpan += 1;
      } else {
        out.push({
          key: w.phaseKey,
          x1: w.label,
          x2: w.label,
          label: MATVEEV_PHASE_META[w.phaseKey].shortLabel,
          weekSpan: 1,
        });
      }
    });
    return out;
  }, [model.weeks]);

  const yMax = useMemo(() => {
    const maxVal = Math.max(...chartData.map((d) => d.volumeValue), 0);
    return metric === 'minutes'
      ? Math.max(120, Math.ceil((maxVal * 1.2) / 60) * 60)
      : Math.max(600, Math.ceil((maxVal * 1.2) / 200) * 200);
  }, [chartData, metric]);

  const minChartWidthPx = model.weeks.length > 8 ? model.weeks.length * 64 : undefined;

  const openEditor = () => {
    const base = model.phases.map((p) => ({ ...p }));
    setDraftPhases(base);
    setShowEditor(true);
  };

  const applySuggestionInEditor = () => {
    const suggested = suggestMatveevPhases({
      todayIso,
      periodizationStart: athlete.periodizationStart,
      periodizationEnd: athlete.periodizationEnd,
      workouts: athlete.workouts || [],
      externalSessions: athlete.externalSessions || [],
      matches: athlete.matches || [],
    });
    setDraftPhases(suggested.phases);
  };

  const updateDraftPhase = (
    key: MatveevPhaseKey,
    patch: Partial<Pick<MatveevPhaseConfig, 'startDate' | 'endDate' | 'focus'>>
  ) => {
    setDraftPhases((prev) =>
      prev.map((p) => (p.key === key ? { ...p, ...patch } : p))
    );
  };

  const handleSavePhases = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSavePlan) return;
    for (const p of draftPhases) {
      if (!p.startDate || !p.endDate) {
        toast.error(`Informe as datas de início e término de "${p.label}".`);
        return;
      }
      if (p.endDate < p.startDate) {
        toast.error(`A data final de "${p.label}" deve ser igual ou posterior à inicial.`);
        return;
      }
    }
    setSaving(true);
    try {
      await onSavePlan({
        phases: draftPhases.map((p) => ({
          ...p,
          focus: p.focus.trim() || MATVEEV_PHASE_META[p.key].defaultFocus,
        })),
        updatedAt: new Date().toISOString(),
      });
      toast.success('Fases de Periodização LB salvas.');
      setShowEditor(false);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível salvar as fases.');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenExport = () => {
    try {
      const rendered = renderMatveevPlanJpegDataUrl({
        athleteName: athlete.name,
        modality: athlete.modality,
        metric,
        model,
        generatedOnIso: todayIso,
      });
      setExportPreview(rendered);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível gerar a imagem.');
    }
  };

  const handleShare = async () => {
    if (!exportPreview) return;
    setSharing(true);
    try {
      const result = await shareMatveevJpeg(
        exportPreview.dataUrl,
        exportPreview.fileName,
        `Periodização LB — ${athlete.name}`
      );
      if (result === 'downloaded') {
        toast.success('Imagem JPEG baixada.');
      }
    } finally {
      setSharing(false);
    }
  };

  const renderTooltip = ({ active, payload }: any) => {
    const point = payload?.[0]?.payload as (MatveevWeekPoint & { volumeValue: number }) | undefined;
    if (!active || !point) return null;
    const totalDone = point.completedCount + point.externalCount;
    return (
      <div className="lb-matveev-tooltip rounded-xl p-3 text-xs shadow-xl max-w-[240px]">
        <p className="font-bold">
          {point.label} · {formatBrDate(point.startDate).slice(0, 5)} a {formatBrDate(point.endDate).slice(0, 5)}
        </p>
        <p className="lb-matveev-muted text-[11px] mt-0.5">{point.phaseLabel}</p>
        <div className="mt-2 pt-2 border-t lb-matveev-divider space-y-1 tabular-nums">
          <p>Minutos: <strong className="font-bold">{fmtInt(point.totalMinutes)} min</strong></p>
          <p>Carga interna: <strong className="font-bold">{fmtInt(point.totalLoad)} UA</strong></p>
          <p>PSE média: <strong className="font-bold">{point.avgRpe !== null ? `${fmtRpe(point.avgRpe)} / 10` : '—'}</strong></p>
          <p className="lb-matveev-muted">
            {totalDone} concluída{totalDone === 1 ? '' : 's'}
            {point.pendingCount > 0 ? ` · ${point.pendingCount} pendente${point.pendingCount === 1 ? '' : 's'}` : ''}
            {point.missedCount > 0 ? ` · ${point.missedCount} não real.` : ''}
          </p>
          {(point.missingDurationCount > 0 || point.missingPseCount > 0) && (
            <p className="text-[10px] lb-matveev-muted">
              Sem registro completo: {point.missingDurationCount > 0 ? `${point.missingDurationCount} sem duração` : ''}
              {point.missingDurationCount > 0 && point.missingPseCount > 0 ? ' · ' : ''}
              {point.missingPseCount > 0 ? `${point.missingPseCount} sem PSE` : ''}
            </p>
          )}
          {point.matches.length > 0 && (
            <div className="pt-1.5 mt-1.5 border-t lb-matveev-divider space-y-0.5">
              {point.matches.map((m) => (
                <p key={m.id} className="font-semibold" style={{ color: 'var(--mv-race)' }}>
                  {m.priority === 'A' ? '★ ' : '• '}
                  {m.title} ({formatBrDate(m.date).slice(0, 5)})
                </p>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const activeWk = model.kpis.activeWeek;
  const activeDelta = metric === 'minutes' ? model.kpis.minutesDeltaPct : model.kpis.loadDeltaPct;
  const activeVolumeText = activeWk
    ? metric === 'minutes'
      ? `${fmtInt(activeWk.totalMinutes)}`
      : `${fmtInt(activeWk.totalLoad)}`
    : '—';
  const activeUnit = metric === 'minutes' ? 'min' : 'UA';

  const cycleSubtitleParts = [
    `Ciclo ${formatBrDate(model.cycleStart)} a ${formatBrDate(model.cycleEnd)}`,
    `${model.weeks.length} ${model.weeks.length === 1 ? 'semana' : 'semanas'}`,
  ];
  if (model.targetRace) {
    cycleSubtitleParts.push(`Prova alvo: ${model.targetRace.title} (${formatBrDate(model.targetRace.date).slice(0, 5)})`);
  }
  cycleSubtitleParts.push(model.isSuggested ? 'Sugestão automática' : 'Fases personalizadas');

  return (
    <section
      className="lb-matveev-chart w-full min-w-0 rounded-3xl border p-4 sm:p-6 shadow-xl"
      aria-label="Organização da Periodização LB e volume semanal"
    >
      {/* Header */}
      <header className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="min-w-0">
          <h4 className="text-base sm:text-lg font-black tracking-tight" style={{ textWrap: 'balance' }}>
            Organização da Periodização · LB
          </h4>
          <p className="lb-matveev-muted text-xs mt-1.5 leading-relaxed">
            {cycleSubtitleParts.join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {role === 'coach' && onSavePlan && (
            <button
              type="button"
              onClick={openEditor}
              className="lb-matveev-action min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>Ajustar Fases</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenExport}
            className="lb-matveev-action-primary min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Exportar JPEG</span>
          </button>
        </div>
      </header>

      {/* KPI Strip (clean hairline columns, tabular numerals) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 py-5 mt-3 border-b lb-matveev-divider tabular-nums">
        <div className="min-w-0">
          <p className="lb-matveev-muted text-xs">
            {metric === 'minutes' ? 'Volume da semana' : 'Carga interna da semana'}
            {activeWk ? ` (${activeWk.label})` : ''}
          </p>
          <p className="text-2xl sm:text-3xl font-black mt-1.5 leading-none">
            {activeVolumeText}{' '}
            <span className="lb-matveev-muted text-xs font-semibold">{activeUnit}</span>
          </p>
          <p className="lb-matveev-muted text-xs mt-1.5">
            {activeDelta !== null
              ? `${activeDelta >= 0 ? '+' : ''}${activeDelta}% vs. semana anterior`
              : activeWk
                ? `${activeWk.completedCount + activeWk.externalCount} sessão(ões) concluída(s)`
                : 'Sem sessões concluídas'}
          </p>
        </div>

        <div className="min-w-0 sm:pl-6 sm:border-l lb-matveev-divider">
          <p className="lb-matveev-muted text-xs">Carga interna média</p>
          <p className="text-2xl sm:text-3xl font-black mt-1.5 leading-none">
            {model.kpis.avgWeeklyLoad !== null ? fmtInt(model.kpis.avgWeeklyLoad) : '—'}{' '}
            <span className="lb-matveev-muted text-xs font-semibold">UA / semana</span>
          </p>
          <p className="lb-matveev-muted text-xs mt-1.5">
            {model.kpis.avgRpe !== null
              ? `PSE média ${fmtRpe(model.kpis.avgRpe)} / 10`
              : 'Sem PSE registrada no período'}
          </p>
        </div>

        <div className="min-w-0 sm:pl-6 sm:border-l lb-matveev-divider">
          <p className="lb-matveev-muted text-xs">Período atual</p>
          <p className="text-lg sm:text-xl font-black mt-2 leading-snug truncate">
            {model.kpis.activePhaseLabel}
          </p>
          <p className="lb-matveev-muted text-xs mt-1">
            {model.kpis.activeWeekPosition}
          </p>
        </div>
      </div>

      {/* Controls row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-5 mb-4">
        <div className="lb-matveev-seg inline-flex items-center gap-1 p-1 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setMetric('minutes')}
            className={`lb-matveev-seg-btn min-h-[38px] sm:min-h-[32px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
              metric === 'minutes' ? 'is-active' : ''
            }`}
          >
            Minutos
          </button>
          <button
            type="button"
            onClick={() => setMetric('load')}
            className={`lb-matveev-seg-btn min-h-[38px] sm:min-h-[32px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
              metric === 'load' ? 'is-active' : ''
            }`}
          >
            Carga Interna (UA)
          </button>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <label htmlFor="mv-range-select" className="lb-matveev-muted text-xs whitespace-nowrap">
            Período:
          </label>
          <select
            id="mv-range-select"
            value={rangePreset}
            onChange={(e) => setRangePreset(e.target.value as MatveevRangePreset)}
            className="lb-matveev-select min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
          >
            <option value="cycle">Ciclo atual</option>
            <option value="8w">Últimas 8 semanas</option>
            <option value="12w">Últimas 12 semanas</option>
            <option value="all">Histórico completo</option>
          </select>
        </div>
      </div>

      {/* Phase color key strip (clean horizontal text, no static pills) */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mb-3 text-xs">
        {MATVEEV_PHASE_ORDER.map((key) => (
          <span key={key} className="inline-flex items-center gap-2 whitespace-nowrap">
            <span
              className="inline-block w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ background: PHASE_COLOR_VAR[key] }}
              aria-hidden="true"
            />
            <span style={{ color: PHASE_TEXT_VAR[key] }} className="font-semibold">
              {MATVEEV_PHASE_META[key].shortLabel}
            </span>
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 lb-matveev-muted whitespace-nowrap">
          <span
            className="inline-block w-4 h-0.5 rounded-full shrink-0"
            style={{ background: 'var(--mv-line)' }}
            aria-hidden="true"
          />
          PSE média (0–10)
        </span>
        {model.weeks.some((w) => w.hasPrimaryRace) && (
          <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap" style={{ color: 'var(--mv-race)' }}>
            <span aria-hidden="true">★</span>
            Prova alvo
          </span>
        )}
      </div>

      {/* Main Chart Viewport */}
      {model.kpis.hasAnyCompletedData ? (
        <div className="w-full overflow-x-auto pb-2 -mx-1 px-1">
          <div
            className="h-[290px] sm:h-[320px] w-full"
            style={minChartWidthPx ? { minWidth: `${minChartWidthPx}px` } : undefined}
            role="img"
            aria-label="Gráfico semanal de volume e intensidade sobre os períodos LB"
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartData}
                margin={{ top: 28, right: 12, left: 0, bottom: 18 }}
              >
                {bands.map((b, i) => (
                  <ReferenceArea
                    key={`${b.key}-${i}`}
                    yAxisId="volume"
                    x1={b.x1}
                    x2={b.x2}
                    fill={PHASE_BG_VAR[b.key]}
                    fillOpacity={1}
                    stroke="none"
                    ifOverflow="extendDomain"
                  />
                ))}

                <CartesianGrid stroke="var(--mv-grid)" vertical={false} />

                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11 }}
                  height={38}
                  tickFormatter={(val: string) => {
                    const wk = model.weeks.find((w) => w.label === val);
                    return wk ? `${val}` : val;
                  }}
                />
                <YAxis
                  yAxisId="volume"
                  width={48}
                  domain={[0, yMax]}
                  tickCount={5}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => fmtInt(Number(v))}
                  label={{
                    value: metric === 'minutes' ? 'min' : 'UA',
                    position: 'insideTopLeft',
                    dy: -20,
                    fill: 'var(--mv-muted)',
                    fontSize: 11,
                  }}
                />
                <YAxis
                  yAxisId="rpe"
                  orientation="right"
                  width={34}
                  domain={[0, 10]}
                  ticks={[0, 2, 4, 6, 8, 10]}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  label={{
                    value: 'PSE',
                    position: 'insideTopRight',
                    dy: -20,
                    fill: 'var(--mv-muted)',
                    fontSize: 11,
                  }}
                />

                <Tooltip content={renderTooltip} cursor={{ fill: 'rgba(148,163,184,0.08)' }} />

                {model.weeks
                  .filter((w) => w.hasPrimaryRace)
                  .map((w) => (
                    <ReferenceLine
                      key={`race-${w.label}`}
                      yAxisId="volume"
                      x={w.label}
                      stroke="var(--mv-race)"
                      strokeDasharray="4 3"
                      strokeWidth={1.5}
                      label={{
                        value: '★ Prova',
                        position: 'top',
                        fill: 'var(--mv-race)',
                        fontSize: 11,
                        fontWeight: 700,
                      }}
                    />
                  ))}

                <Bar
                  yAxisId="volume"
                  dataKey="volumeValue"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={42}
                  isAnimationActive={false}
                >
                  {chartData.map((entry, idx) => (
                    <Cell
                      key={`cell-${idx}`}
                      fill={entry.phaseKey ? PHASE_COLOR_VAR[entry.phaseKey] : 'var(--mv-accent)'}
                      fillOpacity={entry.isCurrentWeek ? 0.96 : 0.78}
                    />
                  ))}
                </Bar>

                <Line
                  yAxisId="rpe"
                  type="monotone"
                  dataKey="avgRpe"
                  stroke="var(--mv-line)"
                  strokeWidth={2.4}
                  dot={{ r: 3.5, fill: 'var(--mv-line)', strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          {model.weeks.length > 8 && (
            <p className="lb-matveev-muted text-[11px] mt-1 sm:hidden">
              Deslize lateralmente para visualizar todas as {model.weeks.length} semanas do ciclo.
            </p>
          )}
        </div>
      ) : (
        <div className="py-12 px-4 text-center border border-dashed lb-matveev-divider rounded-2xl">
          <p className="text-sm font-bold">Nenhum treino concluído neste período</p>
          <p className="lb-matveev-muted text-xs mt-1.5 max-w-md mx-auto leading-relaxed">
            As barras semanais e a linha de intensidade aparecerão automaticamente assim que houver treinos concluídos ou sessões externas com duração e PSE registradas.
          </p>
          {role === 'coach' && onSavePlan && (
            <button
              type="button"
              onClick={openEditor}
              className="lb-matveev-action mt-4 min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Ajustar datas do ciclo</span>
            </button>
          )}
        </div>
      )}

      {/* Quiet data completeness notice */}
      {(model.kpis.totalMissingDuration > 0 || model.kpis.totalMissingPse > 0) && (
        <p className="lb-matveev-muted text-xs mt-2">
          Nota: {model.kpis.totalMissingDuration > 0 ? `${model.kpis.totalMissingDuration} sessão(ões) sem duração não entraram em minutos` : ''}
          {model.kpis.totalMissingDuration > 0 && model.kpis.totalMissingPse > 0 ? ' · ' : ''}
          {model.kpis.totalMissingPse > 0 ? `${model.kpis.totalMissingPse} sessão(ões) sem PSE não entraram na média de intensidade/UA` : ''}.
        </p>
      )}

      {/* Phase Summary List (single-elevation hairline table, zero nested cards) */}
      <div className="mt-5 pt-4 border-t lb-matveev-divider">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h5 className="text-xs font-black tracking-wide">
            Resumo dos períodos LB no ciclo
          </h5>
          <span className="lb-matveev-muted text-[11px]">
            {model.isSuggested ? 'Sugestão automática com base no ciclo e provas' : 'Organização salva pelo treinador'}
          </span>
        </div>

        <div className="divide-y lb-matveev-phase-strip">
          {model.phaseSummaries.map((phase) => (
            <div
              key={phase.key}
              className="lb-matveev-phase-row py-3 px-2 -mx-2 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-2 transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ background: PHASE_COLOR_VAR[phase.key] }}
                    aria-hidden="true"
                  />
                  <span className="text-xs sm:text-sm font-bold">{phase.label}</span>
                  {phase.primaryRaceCount > 0 && (
                    <span className="text-[11px] font-bold" style={{ color: 'var(--mv-race)' }}>
                      ★ Prova alvo
                    </span>
                  )}
                </div>
                <p className="lb-matveev-muted text-xs mt-0.5 pl-4.5">
                  {formatBrDate(phase.startDate)} – {formatBrDate(phase.endDate)} · {phase.focus}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-4.5 md:pl-0 text-xs tabular-nums shrink-0">
                <span className="lb-matveev-muted">{phase.weekCount} sem.</span>
                <span className="font-bold">{fmtInt(phase.totalMinutes)} min</span>
                <span className="font-bold">{fmtInt(phase.totalLoad)} UA</span>
                <span className="lb-matveev-muted">
                  {phase.avgRpe !== null ? `PSE ${fmtRpe(phase.avgRpe)}` : 'PSE —'}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Phase Editor Modal (Coach Only) */}
      {showEditor &&
        createPortal(
          <div className="lb-matveev-modal-backdrop fixed inset-0 z-[120] flex items-center justify-center p-4">
            <form
              onSubmit={handleSavePhases}
              className="lb-matveev-modal w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border p-5 sm:p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="text-lg font-black">Ajustar Fases LB</h4>
                  <p className="text-xs mt-1" style={{ color: 'var(--mv-modal-muted)' }}>
                    Defina as datas e o foco de cada período do ciclo de {athlete.name}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  aria-label="Fechar"
                  className="lb-matveev-modal-secondary w-10 h-10 rounded-xl flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--mv-modal-border)' }}>
                <span className="text-xs" style={{ color: 'var(--mv-modal-muted)' }}>
                  Datas no formato DD/MM/AAAA
                </span>
                <button
                  type="button"
                  onClick={applySuggestionInEditor}
                  className="lb-matveev-modal-secondary min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Aplicar sugestão automática</span>
                </button>
              </div>

              <div className="divide-y" style={{ borderColor: 'var(--mv-modal-border)' }}>
                {draftPhases.map((phase) => {
                  const meta = MATVEEV_PHASE_META[phase.key];
                  return (
                    <div key={phase.key} className="py-4 first:pt-0 space-y-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-black">{phase.label}</span>
                        <span className="text-[11px]" style={{ color: 'var(--mv-modal-muted)' }}>
                          {meta.hint}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--mv-modal-muted)' }}>
                            Início
                          </label>
                          <BrazilianDateInput
                            value={phase.startDate}
                            onChange={(val) => updateDraftPhase(phase.key, { startDate: val })}
                            className="lb-matveev-modal-field w-full min-h-[42px] px-3 py-2 rounded-xl text-sm"
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--mv-modal-muted)' }}>
                            Término
                          </label>
                          <BrazilianDateInput
                            value={phase.endDate}
                            onChange={(val) => updateDraftPhase(phase.key, { endDate: val })}
                            className="lb-matveev-modal-field w-full min-h-[42px] px-3 py-2 rounded-xl text-sm"
                            required
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--mv-modal-muted)' }}>
                          Foco principal do período
                        </label>
                        <input
                          type="text"
                          value={phase.focus}
                          onChange={(e) => updateDraftPhase(phase.key, { focus: e.target.value })}
                          maxLength={140}
                          placeholder={meta.defaultFocus}
                          className="lb-matveev-modal-field w-full min-h-[42px] px-3 py-2 rounded-xl text-sm"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t" style={{ borderColor: 'var(--mv-modal-border)' }}>
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="lb-matveev-modal-secondary min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="lb-matveev-modal-primary min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Salvando...' : 'Salvar Fases'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* JPEG Export Preview Modal */}
      {exportPreview &&
        createPortal(
          <div className="lb-matveev-modal-backdrop fixed inset-0 z-[120] flex items-center justify-center p-4">
            <div className="lb-matveev-modal w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-3xl border p-5 sm:p-6 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="text-lg font-black">Prévia da imagem JPEG</h4>
                  <p className="text-xs mt-1" style={{ color: 'var(--mv-modal-muted)' }}>
                    Pronta para enviar ao aluno ({metric === 'minutes' ? 'Minutos' : 'Carga Interna em UA'} e PSE).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setExportPreview(null)}
                  aria-label="Fechar prévia"
                  className="lb-matveev-modal-secondary w-10 h-10 rounded-xl flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-2xl overflow-hidden border" style={{ borderColor: 'var(--mv-modal-border)', background: '#f4f7f5' }}>
                <img
                  src={exportPreview.dataUrl}
                  alt={`Periodização LB de ${athlete.name}`}
                  className="w-full h-auto block"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setExportPreview(null)}
                  className="lb-matveev-modal-secondary min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadMatveevJpeg(exportPreview.dataUrl, exportPreview.fileName);
                    toast.success('Imagem JPEG baixada.');
                  }}
                  className="lb-matveev-modal-secondary min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Baixar JPEG</span>
                </button>
                <button
                  type="button"
                  disabled={sharing}
                  onClick={handleShare}
                  className="lb-matveev-modal-primary min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{sharing ? 'Preparando...' : 'Compartilhar'}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
};

export default MatveevPeriodizationChart;
