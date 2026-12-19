import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  ChevronDown,
  Copy,
  RefreshCw,
  Share2,
  UserPlus,
  Users,
} from 'lucide-react';
import type { UserWithPlan } from '../utils/plan';

const statusNames: Record<string, string> = {
  pending: 'Pendente',
  accepted: 'Aceito',
  revoked: 'Revogado',
  expired: 'Expirado',
};

const statusTone: Record<string, string> = {
  pending: 'is-warn',
  accepted: 'is-ok',
  revoked: 'is-err',
  expired: 'is-err',
};

export default function AccessSettings({ user }: { user: UserWithPlan }) {
  const [params] = useSearchParams();
  const requestedAthlete = params.get('athlete') || '';
  const [organizations, setOrganizations] = useState<any[]>([]);
  const [organizationId, setOrganizationId] = useState(user.organizationId || '');
  const [athletes, setAthletes] = useState<any[]>([]);
  const [athleteId, setAthleteId] = useState(requestedAthlete);
  const [role, setRole] = useState('athlete');
  const [username, setUsername] = useState('');
  const [invites, setInvites] = useState<any[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [created, setCreated] = useState<any>(null);
  const [newOrgName, setNewOrgName] = useState('');

  const api = async (path: string, init: RequestInit = {}) => {
    const r = await fetch('/api/accounts/' + path, {
      ...init,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
    });
    const data = await r.json();
    if (r.status === 401) window.dispatchEvent(new Event('lb:session-invalid'));
    if (!r.ok) throw Error(data.error || 'Não foi possível concluir.');
    return data;
  };

  const loadInvites = async () => {
    const data = await api(`access/invites?organizationId=${organizationId}&page=${page}`);
    setInvites(data.items);
    setHasMore(data.hasMore);
  };

  useEffect(() => {
    let alive = true;
    api('access/organizations')
      .then((data) => {
        if (!alive) return;
        setOrganizations(data);
        setOrganizationId((current) => (data.some((o: any) => o.id === current) ? current : data[0]?.id || ''));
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
    setAthleteId('');
    setUsername('');
    setCreated(null);
    setError('');
    setMessage('');
    if (!organizationId) return;
    setLoading(true);
    api(`access/athletes?organizationId=${organizationId}`)
      .then((data) => {
        if (!alive) return;
        setAthletes(data);
        const selected = data.find((a: any) => a.id === requestedAthlete);
        if (selected) {
          setAthleteId(selected.id);
          setUsername(selected.login_username || suggestUsername(selected.name));
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [organizationId, user.token, requestedAthlete]);

  useEffect(() => {
    let alive = true;
    setInvites([]);
    setHasMore(false);
    if (organizationId) {
      api(`access/invites?organizationId=${organizationId}&page=${page}`)
        .then((data) => {
          if (alive) {
            setInvites(data.items);
            setHasMore(data.hasMore);
          }
        })
        .catch((e) => {
          if (alive) setError(e.message);
        });
    }
    return () => {
      alive = false;
    };
  }, [organizationId, page, user.token]);

  function suggestUsername(name: string) {
    return name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.|\.$/g, '')
      .slice(0, 100);
  }

  const chooseAthlete = (id: string) => {
    setAthleteId(id);
    const a = athletes.find((item) => item.id === id);
    setUsername(a ? a.login_username || suggestUsername(a.name) : '');
  };

  const create = async (body: any) => {
    const data = await api('invites', { method: 'POST', body: JSON.stringify(body) });
    setCreated({ ...data, username: body.username, url: `${window.location.origin}/convite#${data.token}` });
    setMessage('Convite gerado. Copie o link ou compartilhe com a pessoa.');
    await loadInvites();
  };

  const submit = async (e: any) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setCreated(null);
    try {
      await create({
        organizationId,
        role,
        username: username.trim(),
        athleteId: role === 'athlete' ? athleteId : null,
      });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (invite: any) => {
    if (!window.confirm(`Revogar o convite de ${invite.username}? O link deixará de funcionar.`)) return;
    setBusy(true);
    setError('');
    try {
      await api(`access/invites/${invite.id}`, { method: 'DELETE' });
      setCreated(null);
      setMessage('Convite revogado.');
      await loadInvites();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const resend = async (invite: any) => {
    if (invite.status === 'pending' && !window.confirm('O link anterior será revogado. Deseja gerar um novo convite?')) return;
    setBusy(true);
    setError('');
    setCreated(null);
    let revoked = false;
    try {
      if (invite.status === 'pending') {
        await api(`access/invites/${invite.id}`, { method: 'DELETE' });
        revoked = true;
      }
      await create({
        organizationId,
        role: invite.role,
        username: invite.username,
        athleteId: invite.athlete_id,
      });
    } catch (e: any) {
      setError((revoked ? 'O link anterior foi revogado. ' : '') + e.message);
      await loadInvites().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const createOrganization = async (e: any) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const org = await api('organizations', { method: 'POST', body: JSON.stringify({ name: newOrgName }) });
      setOrganizations((prev) => [...prev, org]);
      setOrganizationId(org.id);
      setPage(0);
      setRole('coach');
      setNewOrgName('');
      setMessage('Organização criada e vinculada à supervisão. Defina o usuário do treinador e gere o convite.');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const share = created
    ? `Você recebeu um convite para o LB Performance. Usuário: ${created.username}. Defina sua senha no link: ${created.url} O convite vale por 48 horas.`
    : '';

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
              Voltar ao aplicativo
            </Link>
          </div>
          <div className="lb-cfg-title-group">
            <div className="lb-cfg-icon-badge" aria-hidden="true">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h1 className="lb-cfg-title">Acessos e convites</h1>
              <p className="lb-cfg-subtitle">
                Cadastre o atleta no aplicativo e selecione seu nome para criar o acesso. O convite define a senha; o aluno entra depois com usuário e senha.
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
        {message && (
          <p role="status" className="lb-cfg-banner is-ok">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{message}</span>
          </p>
        )}

        <section className="lb-cfg-card lb-cfg-card-compact">
          <label className="lb-cfg-label">
            Organização selecionada
            <select
              className="lb-cfg-field"
              value={organizationId}
              disabled={busy}
              onChange={(e) => {
                setOrganizationId(e.target.value);
                setPage(0);
              }}
            >
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        </section>

        {user.platformAdmin && (
          <details className="lb-cfg-details">
            <summary>
              <span className="inline-flex items-center gap-2">
                <Building2 className="w-4 h-4 opacity-75" aria-hidden="true" />
                Criar organização de um novo treinador
              </span>
              <ChevronDown className="w-4 h-4 opacity-70" aria-hidden="true" />
            </summary>
            <form onSubmit={createOrganization} className="lb-cfg-details-body">
              <label className="lb-cfg-label">
                Nome da organização
                <input
                  required
                  maxLength={100}
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder="Ex.: Studio João Personal"
                  className="lb-cfg-field"
                />
              </label>
              <div>
                <button className="lb-cfg-btn is-primary" disabled={busy}>
                  <Building2 className="w-4 h-4" />
                  Criar organização
                </button>
              </div>
            </form>
          </details>
        )}

        <form onSubmit={submit} className="lb-cfg-card">
          <div>
            <h2 className="lb-cfg-card-title">Convidar ou redefinir acesso</h2>
            <p className="lb-cfg-card-desc">
              Use letras sem acentos, números, ponto, hífen ou @. Para redefinir a senha, informe o usuário já existente.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            {user.platformAdmin && (
              <label className="lb-cfg-label">
                Perfil
                <select
                  className="lb-cfg-field"
                  value={role}
                  onChange={(e) => {
                    setRole(e.target.value);
                    setUsername('');
                  }}
                >
                  <option value="athlete">Aluno</option>
                  <option value="coach">Treinador</option>
                </select>
              </label>
            )}

            {role === 'athlete' && (
              <label className="lb-cfg-label">
                Atleta
                <select
                  required
                  className="lb-cfg-field"
                  value={athleteId}
                  onChange={(e) => chooseAthlete(e.target.value)}
                >
                  <option value="">{loading ? 'Carregando…' : 'Selecione o atleta cadastrado'}</option>
                  {athletes.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.login_username ? ' — usuário cadastrado' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="lb-cfg-label sm:col-span-2">
              Usuário de acesso
              <input
                required
                className="lb-cfg-field"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                minLength={3}
                maxLength={100}
                pattern="[a-zA-Z0-9._@-]{3,100}"
                placeholder="Ex.: joao.silva"
              />
            </label>
          </div>

          {!loading && role === 'athlete' && !athletes.length && (
            <p className="lb-cfg-banner is-info">
              Esta organização ainda não tem atletas. Cadastre o atleta no aplicativo e volte aqui.
            </p>
          )}

          <div>
            <button disabled={busy || !organizationId || loading} className="lb-cfg-btn is-primary">
              <UserPlus className="w-4 h-4" />
              Gerar convite
            </button>
          </div>
        </form>

        {created && (
          <section className="lb-cfg-card" style={{ borderColor: 'var(--cfg-ok-border)' }}>
            <div>
              <h2 className="lb-cfg-card-title">Compartilhar convite · {created.username}</h2>
              <p className="lb-cfg-card-desc">
                Expira em {new Date(created.expires_at).toLocaleString('pt-BR')}. O link só pode ser usado uma vez.
              </p>
            </div>
            <input
              readOnly
              className="lb-cfg-field"
              value={created.url}
              aria-label="Link do convite"
              onFocus={(e) => e.target.select()}
            />
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(share);
                    setMessage('Convite copiado.');
                  } catch {
                    setMessage('Selecione e copie o link acima.');
                  }
                }}
                className="lb-cfg-btn is-ok"
              >
                <Copy className="w-4 h-4" />
                Copiar convite
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(share)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="lb-cfg-btn is-primary"
              >
                <Share2 className="w-4 h-4" />
                Compartilhar pelo WhatsApp
              </a>
            </div>
          </section>
        )}

        <section className="lb-cfg-card">
          <div className="lb-cfg-card-head">
            <div>
              <h2 className="lb-cfg-card-title">Histórico de convites</h2>
              <p className="lb-cfg-card-desc">Página {page + 1} · Gerencie convites pendentes ou redefina acessos.</p>
            </div>
          </div>

          {!invites.length ? (
            <p className="lb-cfg-hint py-4 text-center">Nenhum convite nesta página.</p>
          ) : (
            <div className="space-y-3">
              {invites.map((invite) => (
                <article key={invite.id} className="lb-cfg-item">
                  <div className="lb-cfg-item-head">
                    <div className="min-w-0 flex-1">
                      <p className="lb-cfg-item-title">{invite.username}</p>
                      <p className="lb-cfg-item-sub">
                        {invite.role === 'coach' ? 'Treinador' : invite.athlete_name || 'Aluno'}
                      </p>
                    </div>
                  </div>

                  <div className="lb-cfg-meta">
                    <span className={statusTone[invite.status] || ''}>{statusNames[invite.status] || invite.status}</span>
                    <span aria-hidden="true">·</span>
                    <span>Validade: {new Date(invite.expires_at).toLocaleString('pt-BR')}</span>
                  </div>

                  <div className="lb-cfg-item-actions">
                    <button disabled={busy} onClick={() => resend(invite)} className="lb-cfg-btn is-sm is-ok is-mobile-grow">
                      <RefreshCw className="w-3.5 h-3.5" />
                      {invite.status === 'accepted' ? 'Redefinir acesso' : 'Gerar novo convite'}
                    </button>
                    {invite.status === 'pending' && (
                      <button disabled={busy} onClick={() => revoke(invite)} className="lb-cfg-btn is-sm is-danger is-trailing">
                        Revogar
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}

          <div className="lb-cfg-pagination">
            <button disabled={!page || busy} onClick={() => setPage((p) => p - 1)} className="lb-cfg-btn is-sm is-secondary">
              Anterior
            </button>
            <span className="tabular-nums">Página {page + 1}</span>
            <button disabled={!hasMore || busy} onClick={() => setPage((p) => p + 1)} className="lb-cfg-btn is-sm is-secondary">
              Próxima
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
