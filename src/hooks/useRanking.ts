import { useCallback, useEffect, useState } from 'react';
import type { Athlete } from '../types';
import type { UserWithPlan } from '../utils/plan';
import { formatHtmlConnectionError, isEmbeddedIframe, isHtmlProxyResponse } from '../utils/proxyResponse';
import { buildAthleteRanking, type AthleteRankingEntry } from '../utils/rankingMetrics';

export type RankingItem = AthleteRankingEntry;

function readStoredToken(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem('lb_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.token === 'string' && parsed.token.trim() ? parsed.token.trim() : null;
  } catch {
    return null;
  }
}

export function useRanking(user?: UserWithPlan | null) {
  const [ranking, setRanking] = useState<AthleteRankingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const token = (user as (UserWithPlan & { token?: string }) | null | undefined)?.token || readStoredToken();

  const reload = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function fetchRanking() {
      setLoading(true);
      setError(null);

      if (!token) {
        if (active) {
          setRanking([]);
          setError('Faça login novamente para visualizar o ranking dos seus atletas.');
          setLoading(false);
        }
        return;
      }

      try {
        const res = await fetch('/api/ler?view=dashboard', {
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: 'no-store',
        });
        const text = await res.text();

        if (!active) return;

        if (isHtmlProxyResponse(text)) {
          throw new Error(formatHtmlConnectionError(res.status, isEmbeddedIframe()));
        }

        if (res.status === 401) {
          window.dispatchEvent(new Event('lb:session-invalid'));
          setRanking([]);
          setError('Sua sessão expirou. Entre novamente para carregar o ranking.');
          return;
        }

        if (!res.ok) {
          let message = 'Não foi possível carregar as métricas do ranking.';
          try {
            const parsed = JSON.parse(text);
            if (typeof parsed?.error === 'string' && parsed.error.trim()) {
              message = parsed.error;
            }
          } catch {
            // Keep default friendly message
          }
          throw new Error(message);
        }

        const athletes = JSON.parse(text) as Athlete[];
        if (!Array.isArray(athletes)) {
          throw new Error('Formato inesperado ao ler os atletas.');
        }

        setRanking(buildAthleteRanking(athletes));
      } catch (err: any) {
        if (!active || err?.name === 'AbortError') return;
        setRanking([]);
        setError(err?.message || 'Erro ao carregar o ranking dos atletas.');
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchRanking();

    return () => {
      active = false;
      controller.abort();
    };
  }, [token, reloadTick]);

  return { ranking, loading, error, reload };
}
