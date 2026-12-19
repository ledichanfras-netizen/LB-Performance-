import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  ChevronDown,
  Eye,
  Link2,
  Unlink,
} from 'lucide-react';
import type { UserWithPlan } from '../utils/plan';

const sections: Record<string, string> = {
  wellness: 'Prontidão e bem-estar',
  workouts: 'Treinos e prescrição',
  sessions: 'Sessões externas',
  isometricStrength: 'Força Q/I',
  generalStrength: 'Força geral',
  imtp: 'IMTP',
  cmj: 'CMJ',
  dropJump: 'Drop Jump',
  vo2max: 'VO₂',
  speed: 'Velocidade',
  bioimpedance: 'Bioimpedância',
};

const labels: Record<string, string> = {
  name: 'Nome',
  date: 'Data',
  modality: 'Modalidade',
  birth_date: 'Nascimento',
  gender: 'Sexo',
  goal: 'Objetivo',
  position: 'Posição',
  injury_history: 'Histórico de lesões',
  competitive_level: 'Nível competitivo',
  readiness_score: 'Prontidão',
  fatigue: 'Fadiga',
  sleep: 'Sono',
  stress: 'Estresse',
  soreness: 'Dor muscular',
  mood: 'Humor',
  rpe: 'PSE',
  total_load: 'Carga total',
  duration_minutes: 'Duração (min)',
  status: 'Status',
  feedback: 'Feedback',
  trainer_notes: 'Observações do treinador',
  phase: 'Fase',
  weight: 'Peso',
  height: 'Altura',
  observations: 'Observações',
  exercises: 'Exercícios',
  performed_sets: 'Séries realizadas',
  sets: 'Séries',
  reps: 'Repetições',
  load: 'Carga',
  rest: 'Intervalo',
  notes: 'Observações',
  exercise_name: 'Exercício',
  sleep_quality: 'Qualidade do sono',
  hrv: 'VFC',
  peak_force: 'Força de pico',
  relative_peak_force: 'Força relativa',
  time_to_peak_force: 'Tempo até o pico',
  mean_force: 'Força média',
  impulse: 'Impulso',
};

const hidden = new Set(['id', 'athlete_id', 'workout_id', 'exercise_id', 'created_at', 'updated_at']);

function Fields({ value }: { value: any }) {
  if (value == null) return null;
  if (typeof value !== 'object') {
    return (
      <span className="whitespace-pre-wrap break-words tabular-nums">
        {typeof value === 'boolean' ? (value ? 'Sim' : 'Não') : String(value)}
      </span>
    );
  }
  if (Array.isArray(value)) {
    return (
      <div className="space-y-3 mt-1">
        {value.length ? (
          value.map((item, i) => (
            <div key={i} className="lb-cfg-divider pt-3 first:border-t-0 first:pt-0">
              <Fields value={item} />
            </div>
          ))
        ) : (
          <span className="lb-cfg-hint">Sem registros</span>
        )}
      </div>
    );
  }
  return (
    <dl className="lb-cfg-dl">
      {Object.entries(value)
        .filter(([key, v]) => !hidden.has(key) && v != null && v !== '')
        .map(([key, v]) => (
          <div key={key} className={typeof v === 'object' ? 'sm:col-span-2' : ''}>
            <dt className="lb-cfg-dt">{labels[key] || key.replace(/_/g, ' ')}</dt>
            <dd className="lb-cfg-dd">
              <Fields value={v} />
            </dd>
          </div>
        ))}
    </dl>
  );
}

export default function Supervisor({ user, onView }: { user: UserWithPlan; onView: (user: UserWithPlan) => void }) {
  const navigate = useNavigate();
  const [organizations, setOrganizations] = useState<any[]>([]);
  const [organization, setOrganization] = useState('');
  const [athletes, setAthletes] = useState<any[]>([]);
  const [athlete, setAthlete] = useState('');
  const [kind, setKind] = useState('wellness');
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [coach, setCoach] = useState('');
  const version = useRef(0);

  const api = async (path: string, init: RequestInit = {}) => {
    const response = await fetch('/api/accounts/supervisor/' + path, {
      ...init,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
    });
    const data = await response.json();
    if (response.status === 401) window.dispatchEvent(new Event('lb:session-invalid'));
    if (!response.ok) throw Error(data.error || 'Falha ao carregar.');
    return data;
  };

  const refresh = async () => setOrganizations(await api('organizations'));

  useEffect(() => {
    let alive = true;
    api('organizations')
      .then((data) => {
        if (alive) setOrganizations(data);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [user.token]);

  useEffect(() => {
    let alive = true;
    setAthletes([]);
    setAthlete('');
    setCoach('');
    setDetail(null);
    setPage(0);
    setError('');
    if (organization) {
      setLoading(true);
      api(`organizations/${organization}/athletes`)
        .then((data) => {
          if (alive) setAthletes(data);
        })
        .catch((e) => {
          if (alive) setError(e.message);
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    } else setLoading(false);
    return () => {
      alive = false;
    };
  }, [organization, user.token]);

  useEffect(() => {
    const current = ++version.current;
    setDetail(null);
    setError('');
    if (!organization || !athlete) return;
    setLoading(true);
    api(`organizations/${organization}/athletes/${encodeURIComponent(athlete)}?kind=${kind}&page=${page}`)
      .then((data) => {
        if (version.current === current) setDetail(data);
      })
      .catch((e) => {
        if (version.current === current) setError(e.message);
      })
      .finally(() => {
        if (version.current === current) setLoading(false);
      });
    return () => {
      version.current++;
    };
  }, [organization, athlete, kind, page, user.token]);

  const link = async (org: any) => {
    setBusy(true);
    setError('');
    try {
      await api(`organizations/${org.id}/link`, { method: 'PUT', body: JSON.stringify({ enabled: !org.linked }) });
      if (org.linked && organization === org.id) {
        version.current++;
        setOrganization('');
        setDetail(null);
        setAthletes([]);
      }
      await refresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const openView = async () => {
    setBusy(true);
    setError('');
    try {
      onView(await api(`organizations/${organization}/view`, { method: 'POST', body: JSON.stringify({ coachId: coach }) }));
      navigate('/supervisao/aplicativo');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="lb-cfg-shell">
      <div className="lb-cfg-inner">
        <header className="lb-cfg-header">
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/configuracoes" className="lb-cfg-back">
              <ArrowLeft className="w-4 h-4" />
              Configurações
            </Link>
            <Link to="/hub" className="lb-cfg-back opacity-80">
              Meus atletas
            </Link>
          </div>
          <div className="lb-cfg-title-group">
            <div className="lb-cfg-icon-badge" aria-hidden="true">
              <Eye className="w-5 h-5" />
            </div>
            <div>
              <h1 className="lb-cfg-title">Supervisão de treinadores</h1>
              <p className="lb-cfg-subtitle">
                Acompanhe as organizações vinculadas à sua supervisão. Consulta de atletas, avaliações e treinos; as alterações continuam com o treinador responsável.
              </p>
            </div>
          </div>
        </header>

        {error && (
          <p role="alert" className="lb-cfg-banner is-err">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}

        <details className="lb-cfg-details">
          <summary>
            <span className="inline-flex items-center gap-2">
              <Building2 className="w-4 h-4 opacity-75" aria-hidden="true" />
              Organizações e vínculos ({organizations.length})
            </span>
            <ChevronDown className="w-4 h-4 opacity-70" aria-hidden="true" />
          </summary>
          <div className="lb-cfg-details-body">
            {!organizations.length ? (
              <p className="lb-cfg-hint py-2">Nenhuma organização encontrada.</p>
            ) : (
              organizations.map((org) => (
                <div key={org.id} className="lb-cfg-item">
                  <div className="lb-cfg-item-head">
                    <div className="min-w-0 flex-1">
                      <p className="lb-cfg-item-title">{org.name}</p>
                      <p className="lb-cfg-item-sub">
                        {org.coaches.join(', ') || 'Sem treinador cadastrado'} · {org.athlete_count} atleta(s)
                      </p>
                    </div>
                  </div>
                  <div className="lb-cfg-meta">
                    <span className={org.linked ? 'is-ok' : ''}>
                      {org.linked ? 'Supervisão vinculada' : 'Sem supervisão'}
                    </span>
                  </div>
                  <div className="lb-cfg-item-actions">
                    <button
                      disabled={busy}
                      onClick={() => link(org)}
                      className={`lb-cfg-btn is-sm ${org.linked ? 'is-danger' : 'is-primary'}`}
                    >
                      {org.linked ? <Unlink className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                      {org.linked ? 'Desvincular' : 'Vincular à supervisão'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </details>

        <section className="lb-cfg-card lb-cfg-card-compact">
          <div className="grid sm:grid-cols-3 gap-4">
            <label className="lb-cfg-label">
              Organização / Treinador
              <select value={organization} onChange={(e) => setOrganization(e.target.value)} className="lb-cfg-field">
                <option value="">Selecione uma organização vinculada</option>
                {organizations
                  .filter((o) => o.linked)
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} — {o.coaches.join(', ')}
                    </option>
                  ))}
              </select>
            </label>
            <label className="lb-cfg-label">
              Atleta
              <select
                value={athlete}
                onChange={(e) => {
                  setAthlete(e.target.value);
                  setPage(0);
                }}
                className="lb-cfg-field"
                disabled={!organization}
              >
                <option value="">Selecione o atleta</option>
                {athletes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} — {a.modality}
                  </option>
                ))}
              </select>
            </label>
            <label className="lb-cfg-label">
              Conteúdo
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  setPage(0);
                }}
                className="lb-cfg-field"
              >
                {Object.entries(sections).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        {organization && (
          <section className="lb-cfg-card">
            <div>
              <h2 className="lb-cfg-card-title">Aplicativo na visão do treinador</h2>
              <p className="lb-cfg-card-desc">Mesmas telas e nível de acesso do treinador, em modo somente leitura.</p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="lb-cfg-label flex-1 min-w-[220px]">
                Treinador
                <select className="lb-cfg-field" value={coach} onChange={(e) => setCoach(e.target.value)}>
                  <option value="">Selecione o treinador</option>
                  {(organizations.find((o) => o.id === organization)?.coach_accounts || []).map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.username}
                    </option>
                  ))}
                </select>
              </label>
              <button disabled={!coach || busy} onClick={openView} className="lb-cfg-btn is-primary">
                <Eye className="w-4 h-4" />
                Visualizar como treinador
              </button>
            </div>
          </section>
        )}

        {loading && (
          <p role="status" className="lb-cfg-hint py-4 text-center">
            Carregando dados…
          </p>
        )}

        {organization && !loading && !athletes.length && !error && (
          <p className="lb-cfg-banner is-info">Esta organização ainda não possui atletas cadastrados.</p>
        )}

        {detail && (
          <>
            <details className="lb-cfg-details">
              <summary>
                <span>{detail.athlete.name} · Perfil do atleta</span>
                <ChevronDown className="w-4 h-4 opacity-70" aria-hidden="true" />
              </summary>
              <div className="lb-cfg-details-body">
                <Fields value={detail.athlete} />
              </div>
            </details>

            <section className="lb-cfg-card">
              <div className="lb-cfg-card-head">
                <h2 className="lb-cfg-card-title">{sections[kind]}</h2>
                <span className="lb-cfg-section-kicker tabular-nums">Página {page + 1}</span>
              </div>

              {!detail.records.length ? (
                <p className="lb-cfg-hint py-4 text-center">Sem registros neste conteúdo.</p>
              ) : (
                <div className="space-y-3">
                  {detail.records.map((record: any) => (
                    <article key={record.id} className="lb-cfg-item">
                      <Fields value={record} />
                    </article>
                  ))}
                </div>
              )}

              <div className="lb-cfg-pagination">
                <button disabled={!page || loading} onClick={() => setPage((p) => p - 1)} className="lb-cfg-btn is-sm is-secondary">
                  Anterior
                </button>
                <span className="tabular-nums">Página {page + 1}</span>
                <button disabled={!detail.hasMore || loading} onClick={() => setPage((p) => p + 1)} className="lb-cfg-btn is-sm is-secondary">
                  Próxima
                </button>
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
