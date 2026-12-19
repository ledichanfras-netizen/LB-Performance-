import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Search,
  Trophy,
  Users,
} from 'lucide-react';
import { useRanking } from '../hooks/useRanking';
import type { UserWithPlan } from '../utils/plan';
import {
  RANKING_METRICS,
  formatMetricValue,
  getMetricClassification,
  getMetricDateLabel,
  getMetricValue,
  sortRankingEntries,
  type AthleteRankingEntry,
  type RankingMetricKey,
} from '../utils/rankingMetrics';

function initialsOf(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function classTone(label: string): string {
  const low = label.toLowerCase();
  if (
    low.includes('elite') ||
    low.includes('excelente') ||
    low.includes('referência') ||
    low.includes('máxima') ||
    low.includes('boa prontidão') ||
    low.includes('competitiv') ||
    low.includes('atleta') ||
    low.includes('bom') ||
    low.includes('título') ||
    low.includes('pódio')
  ) {
    return 'is-ok';
  }
  if (low.includes('atenção') || low.includes('consolidação') || low.includes('evolução') || low.includes('elevado')) {
    return 'is-warn';
  }
  if (low.includes('risco') || low.includes('sobrecarga') || low.includes('obesidade')) {
    return 'is-err';
  }
  return '';
}

function formatDelta(delta: number | null | undefined, unit: string, lowerIsBetter = false): string | null {
  if (delta === null || delta === undefined || !Number.isFinite(delta) || delta === 0) return null;
  const sign = delta > 0 ? '+' : '';
  const suffix = unit ? ` ${unit}` : '';
  const num = Number.isInteger(delta) ? String(delta) : delta.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return `${sign}${num}${suffix}${lowerIsBetter ? ' (tempo)' : ''}`;
}

function AthleteAvatar({ entry }: { entry: AthleteRankingEntry }) {
  const [failed, setFailed] = useState(false);
  if (entry.photoUrl && !failed) {
    return (
      <img
        src={entry.photoUrl}
        alt={entry.athlete_name}
        referrerPolicy="no-referrer"
        className="lb-rk-avatar"
        onError={() => setFailed(true)}
      />
    );
  }
  return <span className="lb-rk-avatar-fallback" aria-hidden="true">{initialsOf(entry.athlete_name)}</span>;
}

function MetricDetailPanel({ entry }: { entry: AthleteRankingEntry }) {
  const cells: Array<{
    label: string;
    value: string;
    sub: string;
    delta?: number | null;
    deltaText?: string | null;
    lowerIsBetter?: boolean;
  }> = [
    {
      label: 'Índice Geral (LBX)',
      value: entry.lbx.score > 0 ? `${entry.lbx.score} pts` : '—',
      sub: `${entry.lbx.tierLabel} · ${entry.lbx.categoryLabel}`,
      delta: entry.lbx.baselineDelta,
      deltaText: formatDelta(entry.lbx.baselineDelta, 'pts'),
    },
    {
      label: 'Força Relativa',
      value: entry.forceRel ? `${formatMetricValue(entry.forceRel.value, 'force_rel')} x PC` : '—',
      sub: entry.forceRel ? `${entry.forceRel.classification || entry.forceRel.source || ''}${entry.forceRel.dateLabel ? ` · ${entry.forceRel.dateLabel}` : ''}` : 'Sem avaliação',
      delta: entry.forceRel?.delta,
      deltaText: formatDelta(entry.forceRel?.delta, 'x PC'),
    },
    {
      label: 'Força Máxima',
      value: entry.forceAbs ? `${formatMetricValue(entry.forceAbs.value, 'force_abs')} kgf` : '—',
      sub: entry.forceAbs ? `${entry.forceAbs.source || 'Força'}${entry.forceAbs.dateLabel ? ` · ${entry.forceAbs.dateLabel}` : ''}` : 'Sem avaliação',
      delta: entry.forceAbs?.delta,
      deltaText: formatDelta(entry.forceAbs?.delta, 'kgf'),
    },
    {
      label: 'Salto CMJ',
      value: entry.cmj ? `${formatMetricValue(entry.cmj.value, 'cmj')} cm` : '—',
      sub: entry.cmj ? `${entry.cmj.classification || ''}${entry.cmj.dateLabel ? ` · ${entry.cmj.dateLabel}` : ''}` : 'Sem avaliação',
      delta: entry.cmj?.delta,
      deltaText: formatDelta(entry.cmj?.delta, 'cm'),
    },
    {
      label: 'Salto Abalakov',
      value: entry.abalakov ? `${formatMetricValue(entry.abalakov.value, 'abalakov')} cm` : '—',
      sub: entry.abalakov ? `${entry.abalakov.classification || ''}${entry.abalakov.dateLabel ? ` · ${entry.abalakov.dateLabel}` : ''}` : 'Sem avaliação',
      delta: entry.abalakov?.delta,
      deltaText: formatDelta(entry.abalakov?.delta, 'cm'),
    },
    {
      label: 'Drop Jump (RSI)',
      value: entry.rsi ? formatMetricValue(entry.rsi.value, 'rsi') : '—',
      sub: entry.rsi ? `${entry.rsi.classification || ''}${entry.rsi.dateLabel ? ` · ${entry.rsi.dateLabel}` : ''}` : 'Sem avaliação',
      delta: entry.rsi?.delta,
      deltaText: formatDelta(entry.rsi?.delta, ''),
    },
    {
      label: 'VO₂máx',
      value: entry.vo2max ? `${formatMetricValue(entry.vo2max.value, 'vo2max')} ml/kg/min` : '—',
      sub: entry.vo2max
        ? `${entry.vo2max.classification || ''}${entry.vam ? ` · VAM ${entry.vam.toLocaleString('pt-BR')} km/h` : ''}${entry.vo2max.dateLabel ? ` · ${entry.vo2max.dateLabel}` : ''}`
        : 'Sem avaliação',
      delta: entry.vo2max?.delta,
      deltaText: formatDelta(entry.vo2max?.delta, 'ml/kg/min'),
    },
    {
      label: 'Velocidade 10m',
      value: entry.speed10m ? `${formatMetricValue(entry.speed10m.value, 'speed10m')} s` : '—',
      sub: entry.speed10m ? `${entry.speed10m.classification || ''}${entry.speed10m.dateLabel ? ` · ${entry.speed10m.dateLabel}` : ''}` : 'Sem avaliação',
      delta: entry.speed10m?.delta,
      deltaText: formatDelta(entry.speed10m?.delta, 's', true),
      lowerIsBetter: true,
    },
    {
      label: 'Velocidade 20m',
      value: entry.speed20m ? `${formatMetricValue(entry.speed20m.value, 'speed20m')} s` : '—',
      sub: entry.speed20m ? `${entry.speed20m.classification || ''}${entry.speed20m.dateLabel ? ` · ${entry.speed20m.dateLabel}` : ''}` : 'Sem avaliação',
      delta: entry.speed20m?.delta,
      deltaText: formatDelta(entry.speed20m?.delta, 's', true),
      lowerIsBetter: true,
    },
    {
      label: 'Prontidão Recente',
      value: entry.readiness ? `${entry.readiness.value}%` : '—',
      sub: entry.readiness ? `${entry.readiness.classification || ''}${entry.readiness.dateLabel ? ` · ${entry.readiness.dateLabel}` : ''}` : 'Sem registro',
      delta: entry.readiness?.delta,
      deltaText: formatDelta(entry.readiness?.delta, '%'),
    },
    {
      label: 'Gordura Corporal',
      value: entry.bodyFat ? `${entry.bodyFat.value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '—',
      sub: entry.bodyFat ? `${entry.bodyFat.classification || ''}${entry.bodyFat.dateLabel ? ` · ${entry.bodyFat.dateLabel}` : ''}` : 'Sem avaliação',
      delta: entry.bodyFat?.delta,
      deltaText: formatDelta(entry.bodyFat?.delta, '%'),
      lowerIsBetter: true,
    },
    {
      label: 'Conquistas Confirmadas',
      value: entry.achievements.total > 0 ? String(entry.achievements.total) : '—',
      sub:
        entry.achievements.total > 0
          ? `${entry.achievements.titles} título(s) · ${entry.achievements.podiums} pódio(s) · ${entry.achievements.gold}O ${entry.achievements.silver}P ${entry.achievements.bronze}B`
          : 'Nenhuma confirmada',
    },
  ];

  return (
    <div className="lb-rk-detail">
      {cells.map((cell) => {
        const hasDelta = !!cell.deltaText && cell.delta !== null && cell.delta !== undefined;
        const goodDelta = hasDelta
          ? cell.lowerIsBetter
            ? cell.delta! < 0
            : cell.delta! > 0
          : false;
        return (
          <div key={cell.label} className="lb-rk-metric-cell">
            <span className="lb-rk-metric-label">{cell.label}</span>
            <span className="lb-rk-metric-val">{cell.value}</span>
            <span className="lb-rk-metric-sub">
              {cell.sub}
              {hasDelta && (
                <>
                  {' '}
                  <span className={goodDelta ? 'lb-rk-delta-pos' : 'lb-rk-delta-neg'}>
                    ({cell.deltaText})
                  </span>
                </>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function Ranking({ user }: { user?: UserWithPlan | null }) {
  const { ranking, loading, error, reload } = useRanking(user);
  const [selectedMetric, setSelectedMetric] = useState<RankingMetricKey>('lbx');
  const [search, setSearch] = useState('');
  const [modality, setModality] = useState('all');
  const [level, setLevel] = useState('all');
  const [gender, setGender] = useState<'all' | 'M' | 'F'>('all');
  const [hideUnranked, setHideUnranked] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const metricInfo = useMemo(
    () => RANKING_METRICS.find((m) => m.key === selectedMetric) ?? RANKING_METRICS[0],
    [selectedMetric],
  );

  const modalities = useMemo(() => {
    const set = new Set(ranking.map((r) => r.modality).filter((m) => m && m !== 'Não informada'));
    return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [ranking]);

  const levels = useMemo(() => {
    const set = new Set(ranking.map((r) => r.competitiveLevel).filter((l) => l && l !== 'Não informado'));
    return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [ranking]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ranking.filter((entry) => {
      if (modality !== 'all' && entry.modality !== modality) return false;
      if (level !== 'all' && entry.competitiveLevel !== level) return false;
      if (gender !== 'all' && entry.gender !== gender) return false;
      if (q) {
        const hay = `${entry.athlete_name} ${entry.modality} ${entry.competitiveLevel} ${entry.position}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [ranking, search, modality, level, gender]);

  const { ranked, unranked } = useMemo(
    () => sortRankingEntries(filtered, selectedMetric),
    [filtered, selectedMetric],
  );

  const leader = ranked[0] ?? null;
  const leaderVal = leader ? getMetricValue(leader, selectedMetric) : null;

  const groupAverage = useMemo(() => {
    if (!ranked.length) return null;
    if (selectedMetric === 'achievements') {
      return ranked.reduce((acc, r) => acc + r.achievements.total, 0);
    }
    const vals = ranked.map((r) => getMetricValue(r, selectedMetric)).filter((v): v is number => v !== null);
    if (!vals.length) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  }, [ranked, selectedMetric]);

  const hasFilters = search.trim() !== '' || modality !== 'all' || level !== 'all' || gender !== 'all';

  return (
    <main className="lb-cfg-shell">
      <div className="lb-cfg-inner">
        <header className="lb-cfg-header">
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/hub" className="lb-cfg-back">
              <ArrowLeft size={16} />
              Voltar ao aplicativo
            </Link>
            <Link to="/dashboard" className="lb-cfg-back">
              Dashboard
            </Link>
          </div>
          <div className="lb-cfg-title-row">
            <div className="lb-cfg-title-group">
              <div className="lb-cfg-icon-badge" aria-hidden="true">
                <Trophy size={22} />
              </div>
              <div>
                <h1 className="lb-cfg-title">Ranking de Atletas</h1>
                <p className="lb-cfg-subtitle">
                  Classificação e métricas reais calculadas a partir das avaliações, prontidão e conquistas confirmadas dos seus atletas.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={reload}
              disabled={loading}
              className="lb-cfg-btn is-secondary is-sm"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              Atualizar dados
            </button>
          </div>
        </header>

        {error && (
          <div role="alert" className="lb-cfg-banner is-err">
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
            <div className="flex-1 flex flex-wrap items-center justify-between gap-3">
              <span>{error}</span>
              <button type="button" onClick={reload} className="lb-cfg-btn is-secondary is-sm">
                Tentar novamente
              </button>
            </div>
          </div>
        )}

        {/* KPI summary row */}
        <section className="lb-cfg-kpi-grid" aria-label="Resumo do ranking">
          <div className="lb-cfg-kpi">
            <span className="lb-cfg-kpi-label">Atletas classificados</span>
            <strong className="lb-cfg-kpi-value">{loading ? '—' : ranked.length}</strong>
            <span className="lb-cfg-kpi-sub">
              {loading
                ? 'Carregando avaliações...'
                : `${filtered.length} no filtro · ${ranking.length} cadastrado(s)`}
            </span>
          </div>

          <div className="lb-cfg-kpi">
            <span className="lb-cfg-kpi-label">Líder em {metricInfo.shortLabel}</span>
            <strong className="lb-cfg-kpi-value">
              {loading || !leader
                ? '—'
                : `${formatMetricValue(leaderVal, selectedMetric)}${metricInfo.unit ? ` ${metricInfo.unit}` : ''}`}
            </strong>
            <span className="lb-cfg-kpi-sub">
              {loading ? 'Calculando...' : leader ? leader.athlete_name : 'Sem registro nesta métrica'}
            </span>
          </div>

          <div className="lb-cfg-kpi">
            <span className="lb-cfg-kpi-label">
              {selectedMetric === 'achievements' ? 'Total confirmado' : 'Média do grupo'}
            </span>
            <strong className="lb-cfg-kpi-value">
              {loading || groupAverage === null
                ? '—'
                : selectedMetric === 'achievements'
                ? String(Math.round(groupAverage))
                : `${formatMetricValue(groupAverage, selectedMetric)}${metricInfo.unit ? ` ${metricInfo.unit}` : ''}`}
            </strong>
            <span className="lb-cfg-kpi-sub">
              {metricInfo.direction === 'asc'
                ? 'Menor tempo indica melhor desempenho'
                : metricInfo.shortLabel === 'Conquistas'
                ? 'Soma das conquistas confirmadas'
                : 'Considerando apenas atletas avaliados'}
            </span>
          </div>
        </section>

        {/* Metric selector & filters */}
        <section className="lb-cfg-card" aria-label="Classificações e filtros">
          <div>
            <h2 className="lb-cfg-card-title">Critério de classificação</h2>
            <p className="lb-cfg-card-desc">{metricInfo.description}</p>
          </div>

          <div className="lb-rk-tabs" role="group" aria-label="Selecionar métrica do ranking">
            {RANKING_METRICS.map((m) => (
              <button
                key={m.key}
                type="button"
                className="lb-rk-tab"
                aria-pressed={selectedMetric === m.key}
                onClick={() => setSelectedMetric(m.key)}
              >
                {m.shortLabel}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="flex flex-col gap-1">
              <span className="lb-cfg-section-kicker flex items-center gap-1">
                <Search size={13} />
                Buscar atleta
              </span>
              <input
                type="search"
                className="lb-cfg-field"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nome, modalidade ou posição"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="lb-cfg-section-kicker">Modalidade</span>
              <select
                className="lb-cfg-field"
                value={modality}
                onChange={(e) => setModality(e.target.value)}
                aria-label="Filtrar por modalidade"
              >
                <option value="all">Todas</option>
                {modalities.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="lb-cfg-section-kicker">Nível / Categoria</span>
              <select
                className="lb-cfg-field"
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                aria-label="Filtrar por nível"
              >
                <option value="all">Todos</option>
                {levels.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="lb-cfg-section-kicker">Sexo</span>
              <select
                className="lb-cfg-field"
                value={gender}
                onChange={(e) => setGender(e.target.value as 'all' | 'M' | 'F')}
                aria-label="Filtrar por sexo"
              >
                <option value="all">Todos</option>
                <option value="M">Masculino</option>
                <option value="F">Feminino</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-[13px] font-semibold cursor-pointer" style={{ color: 'var(--cfg-muted)' }}>
              <input
                type="checkbox"
                checked={hideUnranked}
                onChange={(e) => setHideUnranked(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              Ocultar atletas sem registro nesta métrica
            </label>
            {hasFilters && (
              <button
                type="button"
                className="lb-cfg-btn is-secondary is-sm"
                onClick={() => {
                  setSearch('');
                  setModality('all');
                  setLevel('all');
                  setGender('all');
                }}
              >
                Limpar filtros
              </button>
            )}
          </div>
        </section>

        {/* Loading state */}
        {loading && (
          <section className="flex flex-col gap-3" aria-label="Carregando ranking">
            <div className="lb-rk-skeleton" />
            <div className="lb-rk-skeleton" />
            <div className="lb-rk-skeleton" />
            <div className="lb-rk-skeleton" />
          </section>
        )}

        {/* Empty state when no athletes exist */}
        {!loading && !error && ranking.length === 0 && (
          <section className="lb-cfg-card items-center text-center py-10">
            <Users size={34} style={{ color: 'var(--cfg-muted)' }} />
            <div>
              <h2 className="lb-cfg-card-title">Nenhum atleta encontrado</h2>
              <p className="lb-cfg-card-desc">
                Cadastre atletas e registre avaliações (Força, CMJ, VO₂máx, Velocidade ou Prontidão) no Hub para gerar a classificação automática.
              </p>
            </div>
            <Link to="/hub" className="lb-cfg-btn is-primary">
              Abrir Hub de Atletas
            </Link>
          </section>
        )}

        {/* Top 3 podium */}
        {!loading && ranked.length >= 3 && (
          <section className="flex flex-col gap-3" aria-label="Pódio">
            <h2 className="lb-cfg-section-title">Pódio · {metricInfo.label}</h2>
            <div className="lb-rk-podium">
              {ranked.slice(0, 3).map((entry, idx) => {
                const value = getMetricValue(entry, selectedMetric);
                const classification = getMetricClassification(entry, selectedMetric);
                const pos = idx + 1;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={`lb-rk-podium-card${pos === 1 ? ' is-first' : ''}`}
                    onClick={() => setExpandedId((cur) => (cur === entry.id ? null : entry.id))}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`lb-rk-pos is-${pos}`}>{pos}º</span>
                      <span className={`lb-rk-class ${classTone(classification)}`}>{classification}</span>
                    </div>
                    <div className="flex items-center gap-3 min-w-0">
                      <AthleteAvatar entry={entry} />
                      <div className="min-w-0">
                        <div className="text-[15px] font-extrabold truncate" style={{ color: 'var(--cfg-text)' }}>
                          {entry.athlete_name}
                        </div>
                        <div className="text-[12px] truncate" style={{ color: 'var(--cfg-muted)' }}>
                          {entry.modality} · {entry.competitiveLevel}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <span className="lb-rk-value">{formatMetricValue(value, selectedMetric)}</span>
                        {metricInfo.unit && <span className="lb-rk-unit">{metricInfo.unit}</span>}
                      </div>
                      <span className="text-[11px] font-semibold" style={{ color: 'var(--cfg-muted)' }}>
                        {getMetricDateLabel(entry, selectedMetric) || ''}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Ranked list */}
        {!loading && ranked.length > 0 && (
          <section className="flex flex-col gap-3" aria-label="Classificação completa">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="lb-cfg-section-title">Classificação completa · {metricInfo.label}</h2>
              <span className="lb-cfg-section-kicker">
                Toque em um atleta para ver todas as métricas
              </span>
            </div>

            {ranked.map((entry, idx) => {
              const pos = idx + 1;
              const value = getMetricValue(entry, selectedMetric);
              const classification = getMetricClassification(entry, selectedMetric);
              const dateLabel = getMetricDateLabel(entry, selectedMetric);
              const isOpen = expandedId === entry.id;
              const metaParts = [
                entry.modality !== 'Não informada' ? entry.modality : null,
                entry.gender === 'F' ? 'Feminino' : 'Masculino',
                entry.competitiveLevel !== 'Não informado' ? entry.competitiveLevel : null,
                entry.workouts30d > 0 ? `${entry.workouts30d} treino(s)/30d` : null,
                dateLabel,
              ].filter(Boolean);

              return (
                <div key={entry.id} className="lb-rk-row">
                  <button
                    type="button"
                    className="lb-rk-row-btn"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedId((cur) => (cur === entry.id ? null : entry.id))}
                  >
                    <div className="lb-rk-row-left">
                      <span className={`lb-rk-pos${pos <= 3 ? ` is-${pos}` : ''}`}>{pos}º</span>
                      <AthleteAvatar entry={entry} />
                      <div className="min-w-0">
                        <div className="text-[15px] font-extrabold truncate" style={{ color: 'var(--cfg-text)' }}>
                          {entry.athlete_name}
                        </div>
                        <div className="text-[12px] leading-snug" style={{ color: 'var(--cfg-muted)' }}>
                          {metaParts.join(' · ') || 'Sem detalhes adicionais'}
                        </div>
                      </div>
                    </div>

                    <div className="lb-rk-row-right">
                      <div className="text-right">
                        <div>
                          <span className="lb-rk-value">{formatMetricValue(value, selectedMetric)}</span>
                          {metricInfo.unit && <span className="lb-rk-unit">{metricInfo.unit}</span>}
                        </div>
                        <div className={`lb-rk-class ${classTone(classification)}`}>{classification}</div>
                      </div>
                      {isOpen ? (
                        <ChevronUp size={18} style={{ color: 'var(--cfg-muted)' }} />
                      ) : (
                        <ChevronDown size={18} style={{ color: 'var(--cfg-muted)' }} />
                      )}
                    </div>
                  </button>
                  {isOpen && <MetricDetailPanel entry={entry} />}
                </div>
              );
            })}
          </section>
        )}

        {/* Filtered empty state */}
        {!loading && !error && ranking.length > 0 && ranked.length === 0 && (
          <section className="lb-cfg-card items-center text-center py-8">
            <Trophy size={30} style={{ color: 'var(--cfg-muted)' }} />
            <div>
              <h2 className="lb-cfg-card-title">Nenhum atleta com registro em {metricInfo.label}</h2>
              <p className="lb-cfg-card-desc">
                {hasFilters
                  ? 'Tente ajustar os filtros acima ou selecione outra métrica de classificação.'
                  : 'Registre essa avaliação no perfil dos atletas para que eles apareçam nesta classificação.'}
              </p>
            </div>
            {hasFilters && (
              <button
                type="button"
                className="lb-cfg-btn is-secondary"
                onClick={() => {
                  setSearch('');
                  setModality('all');
                  setLevel('all');
                  setGender('all');
                }}
              >
                Limpar filtros
              </button>
            )}
          </section>
        )}

        {/* Unranked section */}
        {!loading && !hideUnranked && unranked.length > 0 && (
          <section className="flex flex-col gap-3" aria-label="Atletas sem registro nesta métrica">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="lb-cfg-section-title">
                Sem registro em {metricInfo.shortLabel} ({unranked.length})
              </h2>
              <span className="lb-cfg-section-kicker">
                Toque para consultar as demais métricas cadastradas
              </span>
            </div>

            {unranked.map((entry) => {
              const isOpen = expandedId === entry.id;
              return (
                <div key={entry.id} className="lb-rk-row">
                  <button
                    type="button"
                    className="lb-rk-row-btn"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedId((cur) => (cur === entry.id ? null : entry.id))}
                  >
                    <div className="lb-rk-row-left">
                      <span className="lb-rk-pos">—</span>
                      <AthleteAvatar entry={entry} />
                      <div className="min-w-0">
                        <div className="text-[15px] font-extrabold truncate" style={{ color: 'var(--cfg-text)' }}>
                          {entry.athlete_name}
                        </div>
                        <div className="text-[12px]" style={{ color: 'var(--cfg-muted)' }}>
                          {entry.modality} · {entry.competitiveLevel} · {entry.assessedPillars} métrica(s) registrada(s)
                        </div>
                      </div>
                    </div>
                    <div className="lb-rk-row-right">
                      <span className="lb-rk-class">Sem avaliação</span>
                      {isOpen ? (
                        <ChevronUp size={18} style={{ color: 'var(--cfg-muted)' }} />
                      ) : (
                        <ChevronDown size={18} style={{ color: 'var(--cfg-muted)' }} />
                      )}
                    </div>
                  </button>
                  {isOpen && <MetricDetailPanel entry={entry} />}
                </div>
              );
            })}
          </section>
        )}
      </div>
    </main>
  );
}
