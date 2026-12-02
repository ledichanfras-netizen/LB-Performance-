import React, { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Athlete } from '../types';
import {
  imtpEvolutionTimeline,
  latestAndPreviousMetric,
  weightSourceLabel,
  type ImtpTimelinePoint,
} from '../utils/imtpRelativeStrength';
import { metricDateLabel, metricDay, metricTimeline } from '../utils/metricTimeline';

type ImtpMetricMode = 'peakForce' | 'relative';

const fmtNum = (n: number, digits: number) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 4) });

export default function MetricEvolution({
  assessments,
  athleteWeight,
  compact = false,
  athleteView = false,
}: {
  assessments: Athlete['assessments'];
  athleteWeight?: number | null;
  compact?: boolean;
  athleteView?: boolean;
}) {
  const [period, setPeriod] = useState(0);
  const [imtpMode, setImtpMode] = useState<ImtpMetricMode>('peakForce');

  const imtpAll = useMemo(
    () => imtpEvolutionTimeline(assessments, athleteWeight),
    [assessments, athleteWeight],
  );

  const otherSeries = useMemo(
    () => [
      {
        key: 'cmj' as const,
        name: 'CMJ',
        athleteTitle: 'Salto · CMJ',
        unit: 'cm',
        color: '#f59e0b',
        digits: 1,
        data: metricTimeline((assessments?.cmj || []).map((x) => ({ date: x.date, value: x.height }))),
      },
      {
        key: 'rsi' as const,
        name: 'RSI • Drop Jump',
        athleteTitle: 'Força reativa · RSI',
        unit: '',
        color: '#a855f7',
        digits: 2,
        data: metricTimeline((assessments?.dropJump || []).map((x) => ({ date: x.date, value: x.rsi ?? NaN }))),
      },
    ],
    [assessments],
  );

  const today = metricDay(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }))!;
  const inPeriod = (time: number) => !period || (time >= today - (period - 1) * 86400000 && time <= today);

  const visibleImtp = useMemo(
    () =>
      imtpAll
        .filter((p) => inPeriod(p.time))
        .map((p) => ({
          ...p,
          value: imtpMode === 'relative' ? p.relativeForce : p.peakForceKgf,
        }))
        .filter((p): p is ImtpTimelinePoint & { value: number } => p.value !== null && Number.isFinite(p.value) && p.value > 0),
    [imtpAll, period, today, imtpMode],
  );

  const visibleOthers = otherSeries.map((s) => ({
    ...s,
    data: s.data.filter((p) => inPeriod(p.time)),
  }));

  const times = [...visibleImtp.map((p) => p.time), ...visibleOthers.flatMap((s) => s.data.map((p) => p.time))];
  const hasTimes = times.length > 0;
  const start = hasTimes ? Math.min(...times) : today;
  const end = hasTimes ? Math.max(...times) : today;
  const domain: [number, number] = start === end ? [start - 86400000, end + 86400000] : [start, end];
  const ticks = [...new Set(times)].sort((a, b) => a - b);
  const axisTicks = ticks.length <= 3 ? ticks : [ticks[0], ticks[Math.floor((ticks.length - 1) / 2)], ticks[ticks.length - 1]];

  const imtpPeakStats = useMemo(
    () => latestAndPreviousMetric(imtpAll, (p) => p.peakForceKgf),
    [imtpAll],
  );
  const imtpRelStats = useMemo(
    () => latestAndPreviousMetric(imtpAll, (p) => p.relativeForce),
    [imtpAll],
  );

  const latestImtpPoint = imtpAll[imtpAll.length - 1] ?? null;
  const peakChange =
    imtpPeakStats.latest && imtpPeakStats.previous
      ? ((imtpPeakStats.latest.value - imtpPeakStats.previous.value) / imtpPeakStats.previous.value) * 100
      : null;
  const relChange =
    imtpRelStats.latest && imtpRelStats.previous
      ? ((imtpRelStats.latest.value - imtpRelStats.previous.value) / imtpRelStats.previous.value) * 100
      : null;

  const imtpActiveDigits = imtpMode === 'relative' ? 2 : 1;
  const imtpActiveUnit = imtpMode === 'relative' ? 'kgf/kg' : 'kgf';
  const imtpActiveTitle = imtpMode === 'relative' ? 'IMTP · Força relativa' : 'IMTP · Força máxima';

  const imtpChart = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="lb-metric-seg inline-flex items-center gap-1 p-1 rounded-xl border" role="group" aria-label="Indicador do gráfico IMTP">
          <button
            type="button"
            aria-pressed={imtpMode === 'peakForce'}
            onClick={() => setImtpMode('peakForce')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              imtpMode === 'peakForce' ? 'is-active' : ''
            }`}
          >
            Força máxima (kgf)
          </button>
          <button
            type="button"
            aria-pressed={imtpMode === 'relative'}
            onClick={() => setImtpMode('relative')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              imtpMode === 'relative' ? 'is-active' : ''
            }`}
          >
            Força relativa (kgf/kg)
          </button>
        </div>
        <span className="text-xs font-bold text-slate-400 tabular-nums">
          {visibleImtp.length} {visibleImtp.length === 1 ? 'dia avaliado' : 'dias avaliados'} no período
        </span>
      </div>
      {visibleImtp.length ? (
        <div className="h-[150px] w-full min-w-0" role="img" aria-label={`Evolução de ${imtpActiveTitle}, ${visibleImtp.length} dias avaliados`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={visibleImtp} margin={{ top: 10, right: 22, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b" opacity={0.2} vertical={false} />
              <XAxis
                dataKey="time"
                type="number"
                scale="time"
                domain={domain}
                ticks={axisTicks}
                tickFormatter={(v) => metricDateLabel(Number(v))}
                minTickGap={24}
                tickMargin={10}
                stroke="#94a3b8"
                fontSize={11}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                width={48}
                domain={['auto', 'auto']}
                tickCount={4}
                tickFormatter={(v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: imtpActiveDigits })}
                stroke="#94a3b8"
                fontSize={10}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                content={({ active, payload }) => {
                  const point = payload?.[0]?.payload as (ImtpTimelinePoint & { value: number }) | undefined;
                  if (!active || !point) return null;
                  return (
                    <div className="lb-metric-tooltip rounded-xl p-3 shadow-xl text-xs max-w-[240px] border">
                      <p className="lb-metric-tooltip-date mb-1">{metricDateLabel(point.time, true)}</p>
                      {point.peakForceKgf !== null && (
                        <p className="font-bold tabular-nums">
                          Força máxima: {fmtNum(point.peakForceKgf, 1)} kgf
                        </p>
                      )}
                      {point.relativeForce !== null && (
                        <p className="font-bold tabular-nums mt-0.5">
                          Força relativa: {fmtNum(point.relativeForce, 2)} kgf/kg
                        </p>
                      )}
                      {point.weightKg !== null && (
                        <p className="lb-metric-tooltip-meta mt-1 tabular-nums">
                          Peso: {fmtNum(point.weightKg, 1)} kg
                          {point.weightSource && point.weightSource !== 'imtp' ? ` (${weightSourceLabel(point.weightSource)})` : ''}
                        </p>
                      )}
                      {point.count > 1 && (
                        <p className="lb-metric-tooltip-meta mt-1">Melhor de {point.count} registros no dia</p>
                      )}
                    </div>
                  );
                }}
              />
              <Line
                type="linear"
                dataKey="value"
                name={imtpActiveUnit}
                stroke={imtpMode === 'relative' ? '#10b981' : '#3b82f6'}
                strokeWidth={2.5}
                dot={{ r: 4, fill: imtpMode === 'relative' ? '#10b981' : '#3b82f6', strokeWidth: 0 }}
                activeDot={{ r: 6 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-xs text-slate-400 py-5">
          {imtpMode === 'relative' && imtpPeakStats.latest
            ? 'Sem peso corporal registrado para calcular a força relativa neste período.'
            : 'Sem avaliações válidas neste período.'}
        </p>
      )}
    </>
  );

  return (
    <div className="min-w-0 space-y-4">
      {compact && <p className="text-xs font-bold text-slate-400">Período dos históricos</p>}
      <div className="flex flex-wrap gap-2" aria-label="Período do gráfico">
        {[
          [30, '30 dias'],
          [90, '90 dias'],
          [180, '180 dias'],
          [0, 'Tudo'],
        ].map(([days, label]) => (
          <button
            key={days}
            type="button"
            aria-pressed={period === days}
            onClick={() => setPeriod(Number(days))}
            className={`px-3 py-2 rounded-xl text-xs font-bold border ${
              period === days
                ? 'bg-brand-primary/10 text-brand-primary border-brand-primary/40'
                : 'text-slate-400 border-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-400">
        Cada métrica tem sua própria escala. Melhor tentativa de cada dia; toque nos pontos para ver os valores.
      </p>
      {hasTimes && (
        <p className="text-xs font-bold text-slate-400">
          {metricDateLabel(start, true)} a {metricDateLabel(end, true)}
        </p>
      )}

      {/* IMTP: Força Máxima + Força Relativa juntos */}
      <div data-metric="imtp" className="lb-metric-tile min-w-0 p-4 rounded-2xl border">
        {compact ? (
          <>
            <div className="flex flex-wrap justify-between items-baseline gap-2 mb-3">
              <div className="flex flex-wrap items-baseline gap-2">
                <h4 className="text-sm font-black text-white">{athleteView ? 'Força · IMTP' : 'IMTP'}</h4>
                {imtpPeakStats.latest && imtpAll.length > 1 && Math.max(...imtpAll.map((p) => p.peakForceKgf ?? 0)) === imtpPeakStats.latest.value && (
                  <span className="text-xs font-black text-brand-primary">Recorde pessoal</span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                {latestImtpPoint ? `Última avaliação: ${metricDateLabel(latestImtpPoint.time, true)}` : 'Sem avaliação registrada'}
              </p>
            </div>
            <div className="lb-metric-imtp-grid grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-400">Força máxima</p>
                <p className="text-xl font-black text-white tabular-nums mt-1">
                  {imtpPeakStats.latest ? `${fmtNum(imtpPeakStats.latest.value, 1)} kgf` : '—'}
                </p>
                <p className="text-xs text-slate-400 mt-1 tabular-nums">
                  {imtpPeakStats.previous
                    ? athleteView
                      ? `Anterior: ${fmtNum(imtpPeakStats.previous.value, 1)} kgf`
                      : `${peakChange! > 0 ? '+' : ''}${fmtNum(peakChange!, 1)}% vs. ${metricDateLabel(imtpPeakStats.previous.time, true)}`
                    : imtpPeakStats.latest
                      ? 'Primeira avaliação'
                      : 'Aguardando dados'}
                </p>
              </div>
              <div className="lb-metric-imtp-col min-w-0">
                <p className="text-xs font-bold text-slate-400">Força relativa</p>
                <p className="text-xl font-black text-white tabular-nums mt-1">
                  {imtpRelStats.latest ? `${fmtNum(imtpRelStats.latest.value, 2)} kgf/kg` : '—'}
                </p>
                <p className="text-xs text-slate-400 mt-1 tabular-nums">
                  {imtpRelStats.latest ? (
                    <>
                      {imtpRelStats.latest.peakForceKgf !== null && imtpRelStats.latest.weightKg !== null && (
                        <span>
                          {fmtNum(imtpRelStats.latest.peakForceKgf, 1)} kgf ÷ {fmtNum(imtpRelStats.latest.weightKg, 1)} kg
                          {imtpRelStats.latest.weightSource && imtpRelStats.latest.weightSource !== 'imtp'
                            ? ` (${weightSourceLabel(imtpRelStats.latest.weightSource)})`
                            : ''}
                          {' · '}
                        </span>
                      )}
                      {imtpRelStats.previous
                        ? athleteView
                          ? `Anterior: ${fmtNum(imtpRelStats.previous.value, 2)} kgf/kg`
                          : `${relChange! > 0 ? '+' : ''}${fmtNum(relChange!, 1)}% vs. ${metricDateLabel(imtpRelStats.previous.time, true)}`
                        : 'Primeira avaliação'}
                    </>
                  ) : imtpPeakStats.latest ? (
                    'Informe o peso corporal para calcular'
                  ) : (
                    'Aguardando dados'
                  )}
                </p>
              </div>
            </div>
            {imtpRelStats.latest && (
              <p className="text-xs text-slate-400 mt-3 pt-2.5 border-t border-slate-700/30">
                <strong className="text-white">
                  {imtpRelStats.latest.value >= 2.5
                    ? 'Zona forte'
                    : imtpRelStats.latest.value >= 2.0
                    ? 'Zona competitiva'
                    : 'Base em construção'}
                </strong>
                {' · '}Força relativa sustenta desacelerações, sprints e protege articulações.
              </p>
            )}
            <details className="mt-3">
              <summary className="text-xs font-black text-brand-primary cursor-pointer py-2">
                Ver histórico de IMTP e força relativa
              </summary>
              <div className="mt-3">{imtpChart}</div>
            </details>
          </>
        ) : (
          imtpChart
        )}
      </div>

      {/* CMJ e RSI */}
      {visibleOthers.map((s, index) => {
        const history = otherSeries[index].data;
        const latest = history[history.length - 1];
        const previous = history[history.length - 2];
        const fmt = (n: number) => fmtNum(n, s.digits);
        const change = latest && previous ? ((latest.value - previous.value) / previous.value) * 100 : null;
        const chart = (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold mb-2">
              <span className="text-slate-300">
                {s.name}
                {s.unit && ` (${s.unit})`}
              </span>
              <span className="text-slate-400 tabular-nums">
                {s.data.length} {s.data.length === 1 ? 'dia avaliado' : 'dias avaliados'} no período
              </span>
            </div>
            {s.data.length ? (
              <div className="h-[150px] w-full min-w-0" role="img" aria-label={`Evolução de ${s.name}, ${s.data.length} dias avaliados`}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={s.data} margin={{ top: 10, right: 22, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#64748b" opacity={0.2} vertical={false} />
                    <XAxis
                      dataKey="time"
                      type="number"
                      scale="time"
                      domain={domain}
                      ticks={axisTicks}
                      tickFormatter={(v) => metricDateLabel(Number(v))}
                      minTickGap={24}
                      tickMargin={10}
                      stroke="#94a3b8"
                      fontSize={11}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      width={48}
                      domain={['auto', 'auto']}
                      tickCount={4}
                      tickFormatter={(v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: s.digits })}
                      stroke="#94a3b8"
                      fontSize={10}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        const point = payload?.[0]?.payload;
                        return active && point ? (
                          <div className="lb-metric-tooltip rounded-xl p-3 shadow-xl text-xs max-w-[220px] border">
                            <p className="lb-metric-tooltip-date mb-1">{metricDateLabel(point.time, true)}</p>
                            <p className="font-bold tabular-nums">
                              {s.name}: {fmtNum(point.value, s.digits)} {s.unit}
                            </p>
                            {point.count > 1 && (
                              <p className="lb-metric-tooltip-meta mt-1">Melhor de {point.count} registros no dia</p>
                            )}
                          </div>
                        ) : null;
                      }}
                    />
                    <Line
                      type="linear"
                      dataKey="value"
                      stroke={s.color}
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: s.color, strokeWidth: 0 }}
                      activeDot={{ r: 6 }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-xs text-slate-400 py-5">Sem avaliações válidas neste período.</p>
            )}
          </>
        );
        return (
          <div key={s.key} data-metric={s.key} className="lb-metric-tile min-w-0 p-4 rounded-2xl border">
            {compact ? (
              <>
                <div className="flex flex-wrap justify-between items-start gap-3">
                  <div>
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h4 className="text-sm font-black text-white">{athleteView ? s.athleteTitle : s.name}</h4>
                      {latest && history.length > 1 && Math.max(...history.map((p) => p.value)) === latest.value && (
                        <span className="text-xs font-black text-brand-primary">Recorde pessoal</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      {latest ? `Última avaliação: ${metricDateLabel(latest.time, true)}` : 'Sem avaliação registrada'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xl font-black text-white tabular-nums">{latest ? `${fmt(latest.value)} ${s.unit}` : '—'}</p>
                    <p className="text-xs text-slate-400 mt-1 tabular-nums">
                      {previous
                        ? athleteView
                          ? `Anterior: ${fmt(previous.value)} ${s.unit}`
                          : `${change! > 0 ? '+' : ''}${fmt(change!)}% vs. ${metricDateLabel(previous.time, true)}`
                        : latest
                          ? 'Primeira avaliação'
                          : 'Aguardando dados'}
                    </p>
                  </div>
                </div>
                {latest && (
                  <p className="text-xs text-slate-400 mt-2.5 pt-2.5 border-t border-slate-700/30">
                    <strong className="text-white">
                      {s.key === 'rsi'
                        ? latest.value >= 2.0
                          ? 'Zona elástica elite'
                          : latest.value >= 1.5
                          ? 'Zona reativa boa'
                          : 'Em desenvolvimento'
                        : latest.value >= 42
                        ? 'Potência vertical alta'
                        : latest.value >= 34
                        ? 'Potência estável'
                        : 'Base em construção'}
                    </strong>
                    {' · '}
                    {s.key === 'rsi'
                      ? 'Mede a velocidade de reação no contato com o solo em mudanças de direção.'
                      : 'Indica potência dos membros inferiores e frescor do sistema nervoso.'}
                  </p>
                )}
                <details className="mt-3">
                  <summary className="text-xs font-black text-brand-primary cursor-pointer py-2">Ver histórico de {s.name}</summary>
                  <div className="mt-3">{chart}</div>
                </details>
              </>
            ) : (
              chart
            )}
          </div>
        );
      })}
    </div>
  );
}
