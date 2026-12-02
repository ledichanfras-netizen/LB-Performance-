import {mergeDashboardAthletes,requireCompleteAthletes} from './utils/progressiveAthletes';
import {applySaveReceiptToAthletes,hasStaleCachedWorkouts,resolveWorkoutExecutionBaseRevision} from './utils/saveReceipts';
import {persistAnamnesisHistory} from './utils/anamnesisSave';
import {ensureSessionServiceReady} from './utils/sessionServiceReady';
import {workoutExecutionPayload} from './utils/workoutExecution';
import {loadPagedAthletes,HistoryChangedError} from './utils/pagedHistory';
import { fetchWithDeadline } from './utils/requestDeadline';
import { formatHtmlConnectionError, isEmbeddedIframe, isHtmlProxyResponse } from './utils/proxyResponse';
import { migrateLegacyImtp } from './utils/legacyImtp';
import { generateCompletePeriodization, periodizationBatchPrompt } from './utils/periodizationGeneration';
import {buildGymContext,gymPrinciples,progressionGuidance,reviewGymProposal} from './utils/periodizationIntelligence';
import {reviewPeriodization} from './components/PeriodizationProposalReview';
import {generateAthleteDecisionMatrix} from './utils/decisionMatrixEngine';
import { FollowUpType } from './utils/followUp';
import { normalizeExerciseLibrary } from "./utils/exerciseLaterality";
import { persistPeriodization } from './utils/periodizationSave';
import { orderedExercises } from "./utils/exerciseOrder";

import { useState, useEffect, useRef, useMemo } from 'react';
import { athleteCacheKey, isSupervisedToken, purgeFictitiousAthletes } from './utils/accountCache';
import { Athlete, AssessmentType, WellnessEntry, Workout, PrescribedExercise, ExerciseSet, ExternalSession } from './types';
import { calculateReadiness, calculateWorkoutLoad, calculateAdvancedMetrics, calculateAge, getSafeDateTime, getLocalDateString, mergeAthletesWithLocalCache, recordDeletedItemId, sanitizeAthleteData, parseWeightValue, parseRepetitions, parsePerSetWeights } from './utils';
import { ENRICHED_LIBRARY } from './data/exercises';
import toast from 'react-hot-toast';
import { GoogleGenAI, Type } from "@google/genai";
import { supabaseService, logError, isNetworkError, isPermissionDeniedError } from './services/supabaseService';
import { generateModelAthlete } from './seedData';
import { isSupabaseConfigured } from './lib/supabase';

// Safely wrapped localStorage to prevent crashes on restricted engines/mobile frames/iframes
const safeLocalStorage = {
  getItem: (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  },
  setItem: (key: string, value: string): void => {
    try {
      localStorage.setItem(key, value);
    } catch (e) {}
  },
  removeItem: (key: string): void => {
    try {
      localStorage.removeItem(key);
    } catch (e) {}
  }
};

// Resilient fetch helper that automatically retries when network errors occur (such as during backend restarts)
async function fetchWithRetry(url: string, options: RequestInit = {}, retries = 3, delayMs = 1200): Promise<Response> {
  let attempt = 1;
  while (attempt <= retries) {
    try {
      if(options.signal?.aborted)throw new DOMException("Operação interrompida.","AbortError");
      const response = await fetchWithDeadline(url, { cache: 'no-store', credentials: 'include', ...options });
      if ((url === '/api/salvar' || (!options.method || options.method==='GET')) && [502, 503, 504].includes(response.status) && attempt < retries) {
        await response.text();
        await new Promise(resolve => setTimeout(resolve, delayMs));
        delayMs *= 2;
        attempt++;
        continue;
      }
      return response;
    } catch (error: any) {
      if(options.signal?.aborted)throw error;
      const isNetErr = error && (
        error.name === 'TypeError' ||
        (error.message && (
          error.message.toLowerCase().includes('failed to fetch') ||
          error.message.toLowerCase().includes('network error') ||
          error.message.toLowerCase().includes('load failed') ||
          error.message.toLowerCase().includes('aborted')
        ))
      );
      if (!isNetErr || attempt === retries) {
        throw error;
      }
      console.warn(`[resilientFetch] Tentativa ${attempt}/${retries} falhou para ${url} (${error.message || error}). Re-tentando em ${delayMs}ms...`);
      await new Promise(resolve => setTimeout(resolve, delayMs));
      delayMs *= 2; // Exponential backoff
      attempt++;
    }
  }
  throw new Error("Falha ao conectar com o servidor. Por favor, verifique sua conexão.");
}

// Keep saves in order: retries of an older snapshot must finish before a newer edit.
let saveRequestTail: Promise<unknown> = Promise.resolve();
function resilientFetch(url: string, options: RequestInit = {}, retries = 3, delayMs = 1200): Promise<Response> {
  if (url !== '/api/salvar' && !url.endsWith('/execution') && !url.endsWith('/anamnesis')) return fetchWithRetry(url, options, retries, delayMs);
  const request = saveRequestTail.then(() => fetchWithRetry(url, options, retries, delayMs));
  saveRequestTail = request.catch(() => undefined);
  return request;
}

const ensureImtpAndMigrate = migrateLegacyImtp;

export const useAthletes = (token?: string | null) => {
  const readOnly = isSupervisedToken(token);
  const cacheKey = athleteCacheKey(token);
  const activeTokenRef=useRef(token);activeTokenRef.current=token;
  const stateOwnerRef=useRef(token);
  const detailRequests=useRef(new Map<string,Promise<Athlete>>());
  const [loadError,setLoadError]=useState<string|null>(null);
  const [rawAthletes, setRawAthletes] = useState<Athlete[]>(() => {
    try {
      if (typeof localStorage !== 'undefined') purgeFictitiousAthletes(localStorage);
    } catch {}
    if(!token || readOnly) return [];
    // Lazy initialization from cache for instant load
    const cached = safeLocalStorage.getItem(cacheKey);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        const list = Array.isArray(parsed) ? parsed.filter(a => a && a.id && !a.id.startsWith('model-') && !a.id.startsWith('featured-') && a.id !== 'meta-custom-library-exercises') : [];
        return list;
      } catch (e) {
        return [];
      }
    }
    return [];
  });

  const sortWorkoutExercises = (a: Athlete): Athlete => {
    return {
      ...a,
      workouts: (a.workouts || []).map(w => {
        const exs = Array.isArray(w.exercises) ? [...w.exercises] : [];
        return { ...w, exercises: orderedExercises(exs) };
      })
    };
  };

  const sortWellnessEntries = (wellness: WellnessEntry[] | undefined): WellnessEntry[] => {
    if (!Array.isArray(wellness)) return [];
    return [...wellness].sort((x, y) => getSafeDateTime(y.date) - getSafeDateTime(x.date));
  };

  const normalizeAthlete = (a: Athlete): Athlete => {
    const sanitized = sanitizeAthleteData(a);
    const normalized = sortWorkoutExercises(ensureImtpAndMigrate(sanitized));
    return {
      ...normalized,
      wellness: sortWellnessEntries(normalized.wellness)
    };
  };

  const athletes = useMemo(()=>stateOwnerRef.current===token?rawAthletes.map(normalizeAthlete):[],[rawAthletes,token]);

  const setAthletes = (v: Athlete[] | ((prev: Athlete[]) => Athlete[])) => {
    if (typeof v === 'function') {
      setRawAthletes(prev => {
        const mappedPrev = prev.map(a => normalizeAthlete(a));
        return v(mappedPrev).map(normalizeAthlete);
      });
    } else {
      setRawAthletes(v.map(normalizeAthlete));
    }
  };
  const [loading, setLoading] = useState(Boolean(token));
  const [syncing, setSyncing] = useState(false);
  const [iframeCookieWarning, setIframeCookieWarning] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date>(new Date());

  // Refs for tracking synchronization state and avoiding stale closures / timer resets
  const syncDataRef = useRef<(isSilent?: boolean) => Promise<boolean>>(async () => false);
  const syncingRef = useRef(false);
  const lastSyncTimeRef = useRef<number>(Date.now());
  const athletesRef = useRef<Athlete[]>(athletes);
  const saveRevisionRef = useRef(0);
  const pendingSavesRef = useRef(0);
  const pendingSnapshotSaveRef = useRef<Promise<unknown>>(Promise.resolve());
  const reconciledWorkoutRevisionsRef = useRef<Map<string, { fromRevision?: string; toRevision: string }>>(new Map());

  // Keep references updated on every render
  useEffect(() => {
    syncingRef.current = syncing;
    syncDataRef.current = syncData;
    athletesRef.current = athletes;
  });

  // Update cache whenever athletes change
  useEffect(() => {
    if (!readOnly && stateOwnerRef.current===token && athletes.length > 0) {
      safeLocalStorage.setItem(cacheKey, JSON.stringify(athletes));
    }
  }, [athletes, cacheKey]);

  const updateUnsavedDrafts = (saved: Athlete[], failed: boolean) => {
    const key = `${cacheKey}:unsaved`;
    let drafts: Athlete[] = [];
    try { drafts = JSON.parse(safeLocalStorage.getItem(key) || '[]'); } catch {}
    const ids = new Set(saved.map(a=>a.id));
    drafts = drafts.filter(a=>!ids.has(a.id));
    if (failed) drafts.push(...saved);
    if (drafts.length) safeLocalStorage.setItem(key, JSON.stringify(drafts)); else safeLocalStorage.removeItem(key);
  };

  const acceptSaveReceipt = async (res: Response, saved: Athlete[]) => {
    const receipt = await res.json();
    if (receipt.workoutRevisions) {
      for (const a of saved) {
        if (Array.isArray(a.workouts)) {
          for (const w of a.workouts) {
            const nextRev = receipt.workoutRevisions[w.id];
            if (nextRev && w.updatedAt !== nextRev) {
              reconciledWorkoutRevisionsRef.current.set(w.id, { fromRevision: w.updatedAt, toRevision: nextRev });
            }
          }
        }
      }
    }
    const updatedSaved = applySaveReceiptToAthletes(saved, receipt);
    for (let i = 0; i < saved.length; i++) Object.assign(saved[i], updatedSaved[i]);
    setAthletes(prev => applySaveReceiptToAthletes(prev, receipt));
  };

  const api = {
    async loadAthletes(isSilent = false,view:'full'|'dashboard'='full',athleteId?:string): Promise<Athlete[]> {
      const controller=new AbortController();
      let timeout:ReturnType<typeof setTimeout>;
      const timeoutPromise = new Promise<Athlete[]>((_, reject) => {
        timeout=setTimeout(()=>{controller.abort();reject(new Error('TIMEOUT_GLOBAL'));},view==='dashboard'?30000:120000);
      });

      const fetchPromise = (async (): Promise<Athlete[]> => {
        try {
          if (token) {
            console.log('Tentando carregar dados da API local (/api/ler)...');
            const read=async (url:string)=>{
            const res = await resilientFetch(url, {
              signal: controller.signal,
              headers: {
                'Authorization': `Bearer ${token}`
              }
            });
            const resText = await res.text();
            if (isHtmlProxyResponse(resText)) {
              const inIframe = isEmbeddedIframe();
              if (inIframe) setIframeCookieWarning(true);
              throw new Error(formatHtmlConnectionError(res.status, inIframe));
            }
            if(res.status===409)throw new HistoryChangedError();
            if (!res.ok) {
              if (readOnly && (res.status === 401 || res.status === 403 || res.status === 402)) {
                window.dispatchEvent(new Event('lb:supervision-invalid'));
                return [];
              }
              if (res.status === 401) {
                window.dispatchEvent(new Event('lb:session-invalid'));
                return [];
              }
              throw new Error(`Erro do servidor (/api/ler): ${res.status} ${resText}`);
            }
            return JSON.parse(resText);
            };
            return view==='dashboard'?await read('/api/ler?view=dashboard'):await loadPagedAthletes(read,athleteId);
          }
          console.log('Tentando carregar dados do Supabase...');
          return await supabaseService.loadAthletes();
        } catch (error: any) {
          if (!token && isPermissionDeniedError(error)) {
            console.warn('[Hooks] Permissão restrita no Supabase (código 42501). Carregando cache local.');
            const cached = safeLocalStorage.getItem('lb_athletes_cache');
            if (cached) {
              try {
                const parsed = JSON.parse(cached).filter((a: any) => a && a.id && !a.id.startsWith('model-') && !a.id.startsWith('featured-'));
                if (parsed.length > 0) return parsed;
              } catch (e) {}
            }
            return [];
          }
          const isIframeErr = error.message && (error.message.includes('bloqueou') || error.message.includes('Unexpected token') || error.message.includes('cookie'));
          if (isIframeErr) {
            setIframeCookieWarning(true);
            console.warn('Erro detectado no carregamento (Cookies bloqueados no iframe):', error.message);
          } else if (isNetworkError(error)) {
            console.warn('Erro de rede no carregamento:', error.message || error);
          } else {
            console.error('Erro crítico no carregamento:', error);
          }
          throw error;
        }
      })();

      return Promise.race([fetchPromise, timeoutPromise]).finally(()=>{clearTimeout(timeout!);controller.abort();}).catch(err => {
        const isIframeErr = err.message && (err.message.includes('bloqueou') || err.message.includes('Unexpected token') || err.message.includes('cookie'));
        if (isIframeErr) {
          setIframeCookieWarning(true);
          console.warn('Carregamento interrompido (Cookies bloqueados no iframe):', err.message);
        } else if (isNetworkError(err)) {
          console.warn('Carregamento interrompido devido a erro de rede:', err.message || err);
        } else {
          console.warn('Carregamento interrompido:', err.message);
        }
        if (err.message === 'TIMEOUT_GLOBAL' && !isSilent && athletesRef.current.length === 0) {
          toast.error("O servidor demorou para responder. Operando em modo offline seguro.", { id: 'timeout-global-toast' });
        }
        throw err;
      });
    },
    async saveAthletes(athletes: Athlete[]): Promise<void> {
      if(readOnly)throw Error("Supervisão somente leitura.");
      try {
        if (token) {
          console.log('Sincronizando via API local (/api/salvar)...');
          const task = (async () => {
            const res = await resilientFetch('/api/salvar', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify(athletes)
            });
            if (!res.ok) {
              if (res.status === 401) {
                window.dispatchEvent(new Event('lb:session-invalid'));
                throw new Error('Sessão expirada. Entre novamente para salvar.');
              }
              const errText = await res.text();
              let errorMsg = errText;
              try {
                const parsed = JSON.parse(errText);
                errorMsg = parsed.error || parsed.detail || parsed.message || errText;
              } catch (e) {}
              const error = new Error(`Erro do servidor (/api/salvar): ${errorMsg}`);
              (error as any).status = res.status;
              throw error;
            }
            await acceptSaveReceipt(res, athletes);
          })();
          pendingSnapshotSaveRef.current = task.catch(() => undefined);
          await task;
          return;
        }
        await supabaseService.saveAthletes(athletes);
      } catch (error: any) {
        if (!token && isPermissionDeniedError(error)) {
          console.warn('[Hooks] Permissão negada no Supabase ao salvar atletas. Mantendo em cache local.');
          return;
        }
        logError('Database/Supabase Save Error:', error);
        throw error;
      }
    },
    async saveAthlete(athlete: Athlete): Promise<void> {
      if(readOnly)throw Error("Supervisão somente leitura.");
      try {
        if (token) {
          console.log(`[Hooks] Sincronizando atleta via API local (/api/salvar)...`);
          const task = (async () => {
            const res = await resilientFetch('/api/salvar', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify([athlete])
            });
            if (!res.ok) {
              if (res.status === 401) {
                window.dispatchEvent(new Event('lb:session-invalid'));
                throw new Error('Sessão expirada. Entre novamente para salvar.');
              }
              const errText = await res.text();
              let errorMsg = errText;
              try {
                const parsed = JSON.parse(errText);
                errorMsg = parsed.error || parsed.detail || parsed.message || errText;
              } catch (e) {}
              const error = new Error(`Erro do servidor (/api/salvar): ${errorMsg}`);
              (error as any).status = res.status;
              throw error;
            }
            await acceptSaveReceipt(res, [athlete]);
          })();
          pendingSnapshotSaveRef.current = task.catch(() => undefined);
          await task;
          return;
        }
        console.log(`[Hooks] Salvando atleta ${athlete.id} no Supabase...`);
        await supabaseService.saveAthlete(athlete);
      } catch (error: any) {
        if (!token && isPermissionDeniedError(error)) {
          console.warn(`[Hooks] Permissão negada no Supabase ao salvar atleta '${athlete.name}'. Mantendo em cache local.`);
          return;
        }
        logError('Database/Supabase Save Athlete Error:', error);
        throw error;
      }
    }
  };

  const syncData = async (isSilent = false):Promise<boolean> => {
    if (pendingSavesRef.current > 0) return false;
    // Login must never wait for athlete data or an anonymous database request.
    if (!token) { setRawAthletes([]); setLoading(false); return false; }
    if (syncingRef.current) {
      console.log('[Sync] Sincronização já em andamento. Ignorando requisição concorrente.');
      return false;
    }
    syncingRef.current = true;
    setSyncing(true);
    if (!isSilent) setLoading(true);
    try {
      if (!isSupabaseConfigured && !token) {
        console.log('[Sync] Banco/Supabase não configurado e sem token. Utilizando apenas cache local/armazenamento offline.');
        const cached = safeLocalStorage.getItem(cacheKey);
        if (cached) {
          try {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0 && athletes.length === 0) {
              setAthletes(parsed.filter(a => !a.id.startsWith('model-')));
            }
          } catch (e) {}
        }
        return false;
      }

      console.log('Buscando atletas do banco de forma resiliente...');
      const readRevision = saveRevisionRef.current;
      const data = await api.loadAthletes(isSilent,'dashboard');
      if(activeTokenRef.current!==token)return false;
      setLoadError(null);
      // A response started before an edit must not replace the newly ordered workout.
      if (readRevision !== saveRevisionRef.current) return false;
      if (data) {
        if(readOnly || (token && data.filter(a=>a.id!=='meta-custom-library-exercises').length===0 && athletesRef.current.filter(a=>!a.id.startsWith('featured-') && !a.id.startsWith('model-')).length===0)){setAthletes(data.filter(a=>!a.id.startsWith('model-') && a.id!=='meta-custom-library-exercises'));setLastSyncedAt(new Date());lastSyncTimeRef.current=Date.now();return true;}
        // Extract meta custom library if present
        const metaRow = data.find(a => a.id === 'meta-custom-library-exercises');
        if (metaRow && metaRow.injuryHistory) {
          try {
            const parsed = JSON.parse(metaRow.injuryHistory);
            if (parsed && typeof parsed === 'object') {
              if (Array.isArray(parsed.customLibraryExercises)) {
                localStorage.setItem("LB_CUSTOM_LIBRARY_EXERCISES", JSON.stringify(parsed.customLibraryExercises));
              }
              if (Array.isArray(parsed.deletedExerciseIds)) {
                localStorage.setItem("LB_DELETED_LIBRARY_EXERCISES", JSON.stringify(parsed.deletedExerciseIds));
              }
              window.dispatchEvent(new Event('custom-library-synced'));
              console.log("[Sync] Biblioteca de exercícios sincronizada com sucesso do banco.");
            }
          } catch (e) {
            console.warn("[Sync] Erro ao carregar biblioteca customizada do metaRow:", e);
          }
        }

        let filtered = data.filter(a => !a.id.startsWith('model-') && a.id !== 'meta-custom-library-exercises');
        
        if(filtered.length===0){
          setAthletes([]);
          if(!readOnly)safeLocalStorage.setItem(cacheKey,'[]');
          setLastSyncedAt(new Date());lastSyncTimeRef.current=Date.now();return true;
        }

        // Retrieve local athletes from cache and memory to prevent losing offline/unsynced entries
        const localCachedAthletes = (() => {
          try {
            const cached = safeLocalStorage.getItem(cacheKey);
            if (cached) {
              const parsed = JSON.parse(cached);
              if (Array.isArray(parsed) && parsed.length > 0) return token ? parsed.filter((a:any)=>!a.id.startsWith('featured-')) : parsed;
            }
          } catch (e) {}
          return athletesRef.current;
        })();

        // Merge remote response safely with local cache/state, invalidating stale workout caches
        const summaryById = new Map(filtered.map(s => [s.id, s]));
        const mergedAthletes = mergeDashboardAthletes(localCachedAthletes, filtered).map(athlete => {
          const summary = summaryById.get(athlete.id);
          if (summary && athlete.historyComplete !== false && hasStaleCachedWorkouts(athlete, summary)) {
            return summary;
          }
          return athlete;
        });

        // Detect if new workouts or wellness items arrived from another device during silent background sync
        if (isSilent && athletesRef.current.length > 0) {
          const currentTotalWorkouts = athletesRef.current.reduce((acc, a) => acc + (a.workouts?.length || 0), 0);
          const newTotalWorkouts = mergedAthletes.reduce((acc, a) => acc + (a.workouts?.length || 0), 0);
          const currentTotalWellness = athletesRef.current.reduce((acc, a) => acc + (a.wellness?.length || 0), 0);
          const newTotalWellness = mergedAthletes.reduce((acc, a) => acc + (a.wellness?.length || 0), 0);

          if (newTotalWorkouts > currentTotalWorkouts || newTotalWellness > currentTotalWellness) {
            toast.success("📱 Treino ou Prontidão atualizado por outro dispositivo!", { id: "live-sync-update-toast" });
          }
        }

        setAthletes(mergedAthletes);
        safeLocalStorage.setItem(cacheKey, JSON.stringify(mergedAthletes));
        setLastSyncedAt(new Date());
        console.log('Dados dos atletas atualizados, mesclados e cacheados.');
        lastSyncTimeRef.current = Date.now();
        return true;


      }
    } catch (err: any) {
      if(activeTokenRef.current!==token)return false;
      setLoadError('Não foi possível atualizar os dados. Verifique sua conexão e tente novamente.');
      if (!token && isPermissionDeniedError(err)) {
        console.warn('[Sync] Permissão restrita no Supabase (código 42501). Operando em modo offline persistente.');
        if (!isSilent) {
          toast('Operando em modo local seguro (RLS ativo no Supabase). Seus dados locais estão preservados.', {
            icon: '🛡️',
            id: 'supabase-offline-toast'
          });
        }
        return false;
      }
      const isIframeErr = err.message && (err.message.includes('bloqueou') || err.message.includes('Unexpected token') || err.message.includes('cookie'));
      if (isIframeErr && isEmbeddedIframe()) {
        setIframeCookieWarning(true);
        console.warn('Falha ao sincronizar com Banco de Dados (Cookies bloqueados no iframe):', err.message);
      } else if (isIframeErr) {
        console.warn('Resposta HTML inesperada ao sincronizar com Banco de Dados:', err.message);
      } else if (isNetworkError(err)) {
        console.warn('Falha ao sincronizar com Banco de Dados devido a erro de rede:', err.message || err);
      } else {
        console.error('Falha ao sincronizar com Banco de Dados:', err);
      }
      
      if(readOnly){setAthletes([]);if(!isSilent)toast.error('Não foi possível consultar o treinador. Verifique a conexão ou reabra a supervisão.');return false;}
      // Fallback cache recovery if state is fully empty but local storage has cache
      let hasLocalCache = false;
      if (athletes.length === 0) {
        const cached = safeLocalStorage.getItem(cacheKey);
        if (cached) {
          try {
            const parsed = JSON.parse(cached).filter((a: any) => !a.id.startsWith('model-') && (!token || !a.id.startsWith('featured-')));
            if (parsed.length > 0) {
              setAthletes(parsed);
              hasLocalCache = true;
            }
          } catch (e) {}
        }
      } else {
        hasLocalCache = true;
      }
      
      if (!isSilent) {
        if (!hasLocalCache) {
          toast.error('Banco de dados inacessível. Usando modo de segurança offline.', { id: 'supabase-offline-toast' });
        } else {
          console.warn('Conexão instável com o banco de dados. Utilizando dados locais/offline de forma transparente.');
          toast('Dados disponíveis neste dispositivo. Sincronização pendente.', { id: 'supabase-offline-toast' });
        }
      }
      return false;
    } finally {
      if(activeTokenRef.current===token){
        syncingRef.current = false;
        setSyncing(false);
        if (!isSilent) setLoading(false);
      }
    }
    return false;
  };

  useEffect(() => {
    // Rehydrate this account immediately after login; never display another session's memory.
    stateOwnerRef.current=token;
    syncingRef.current=false;detailRequests.current.clear();setLoadError(null);
    let initial:Athlete[]=[];
    if(token&&!readOnly)try{const cached=JSON.parse(safeLocalStorage.getItem(cacheKey)||'[]');if(Array.isArray(cached))initial=cached;}catch{}
    athletesRef.current=initial;setAthletes(initial);setLoading(!!token&&!initial.length);
    syncData(initial.length>0);

    // Refresh on device return without continuously polling an inactive app.
    const handleRefocusOrOnline = () => {
      const now = Date.now();
      // Coalesce focus/pageshow/visibility events while keeping device returns fresh.
      const MIN_REFOCUS_SYNC_INTERVAL_MS = 30 * 1000;
      if (now - lastSyncTimeRef.current > MIN_REFOCUS_SYNC_INTERVAL_MS && navigator.onLine && document.visibilityState === 'visible' && !syncingRef.current) {
        console.log('[Auto-Sync] Janela ativa e online após inatividade. Sincronizando dados em background...');
        lastSyncTimeRef.current = now;
        syncDataRef.current(true); // Silent sync
      }
    };

    window.addEventListener('focus', handleRefocusOrOnline);
    window.addEventListener('online', handleRefocusOrOnline);
    window.addEventListener('pageshow', handleRefocusOrOnline);
    document.addEventListener('visibilitychange', handleRefocusOrOnline);

    // BroadcastChannel for cross-tab/multi-window synchronization on the same device (Zero bandwidth cost)
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('lb_sports_data_sync');
        bc.onmessage = (event) => {
          if (event.data === 'sync_requested' || event.data === 'data_saved') {
            console.log('[Broadcast-Sync] Notificação de sincronização recebida de outra aba.');
            syncDataRef.current(true);
          }
        };
      }
    } catch (e) {
      console.warn("BroadcastChannel não suportado neste navegador.");
    }

    return () => {
      window.removeEventListener('focus', handleRefocusOrOnline);
      window.removeEventListener('online', handleRefocusOrOnline);
      window.removeEventListener('pageshow', handleRefocusOrOnline);
      document.removeEventListener('visibilitychange', handleRefocusOrOnline);
      if (bc) bc.close();
    };
  }, [token]);

  // Intercept localStorage.setItem to auto-sync custom library exercises to database
  useEffect(() => {
    if(readOnly)return;
    try {
      const originalSetItem = localStorage.setItem;
      localStorage.setItem = function(key, value) {
        if(key === "LB_CUSTOM_LIBRARY_EXERCISES") { try { value = JSON.stringify(normalizeExerciseLibrary(JSON.parse(value))); } catch {} }
        try {
          originalSetItem.apply(this, [key, value]);
        } catch (e) {
          originalSetItem(key, value);
        }
        
        if (key === "LB_CUSTOM_LIBRARY_EXERCISES" || key === "LB_DELETED_LIBRARY_EXERCISES") {
          // Trigger background sync
          setTimeout(() => {
            try {
              const custom = JSON.parse(localStorage.getItem("LB_CUSTOM_LIBRARY_EXERCISES") || "[]");
              const deleted = JSON.parse(localStorage.getItem("LB_DELETED_LIBRARY_EXERCISES") || "[]");
              
              const metaAthlete: Athlete = {
                id: 'meta-custom-library-exercises',
                name: 'Meta Custom Library Exercises',
                dob: '2000-01-01',
                gender: 'M',
                modality: 'Meta',
                injuryHistory: JSON.stringify({
                  customLibraryExercises: custom,
                  deletedExerciseIds: deleted
                }),
                workouts: [],
                wellness: [],
                externalSessions: [],
                assessments: {} as any
              };

              console.log("[Auto-Sync] Salvando biblioteca de exercícios alterada no banco...", custom.length);
              if (token) {
                resilientFetch('/api/salvar', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                  },
                  body: JSON.stringify([metaAthlete])
                }).catch(e => console.warn("[Auto-Sync] Falha ao salvar biblioteca customizada via API:", e));
              } else {
                supabaseService.saveAthlete(metaAthlete).catch(e => console.warn("[Auto-Sync] Falha ao salvar biblioteca customizada via Supabase:", e));
              }
            } catch (err) {
              console.warn("[Auto-Sync] Erro ao processar salvamento automático da biblioteca:", err);
            }
          }, 200);
        }
      };

      const storedLibrary = localStorage.getItem("LB_CUSTOM_LIBRARY_EXERCISES");
      if(storedLibrary) { const repaired = JSON.stringify(normalizeExerciseLibrary(JSON.parse(storedLibrary))); if(repaired !== storedLibrary) localStorage.setItem("LB_CUSTOM_LIBRARY_EXERCISES", repaired); }
      return () => {
        localStorage.setItem = originalSetItem;
      };
    } catch (e) {
      console.warn("Não foi possível interceptar localStorage.setItem:", e);
    }
  }, [token]);

  const ensureAthleteLoaded=async(athleteId:string):Promise<Athlete>=>{
    const current=athletesRef.current.find(a=>a.id===athleteId);
    if(current&&current.historyComplete!==false)return current;
    const key=`${token}:${athleteId}`;
    if(detailRequests.current.has(key))return detailRequests.current.get(key)!;
    const revision=saveRevisionRef.current;
    const task=(async()=>{
      const loaded=(await api.loadAthletes(true,'full',athleteId)).find(a=>a.id===athleteId);
      if(activeTokenRef.current!==token)throw Error('Sessão alterada.');
      if(!loaded)throw Error('Não foi possível encontrar o atleta autorizado. Atualize o painel.');
      requireCompleteAthletes([loaded]);
      if(revision!==saveRevisionRef.current)throw Error('Os dados mudaram durante a leitura. Tente novamente.');
      const existing=athletesRef.current.find(a=>a.id===athleteId);
      const merged=mergeAthletesWithLocalCache(existing?[existing]:[],[loaded],{authoritativeWorkouts:true})[0];
      const next=athletesRef.current.map(a=>a.id===athleteId?merged:a);
      athletesRef.current=next;setAthletes(next);
      return merged;
    })();
    detailRequests.current.set(key,task);
    try{return await task;}finally{detailRequests.current.delete(key);}
  };
  const loadAllAthletes=async():Promise<Athlete[]>=>{
    const revision=saveRevisionRef.current;
    const loaded=await api.loadAthletes(true);
    if(activeTokenRef.current!==token||revision!==saveRevisionRef.current)throw Error('Os dados mudaram. Tente novamente.');
    requireCompleteAthletes(loaded);
    const merged=loaded.map(remote=>mergeAthletesWithLocalCache(athletesRef.current.filter(a=>a.id===remote.id),[remote],{authoritativeWorkouts:true})[0]);
    requireCompleteAthletes(merged);
    athletesRef.current=merged;setAthletes(merged);
    return merged;
  };

  const save = async (newAthletes: Athlete[], specificAthleteId?: string | string[]) => {
    try{requireCompleteAthletes(specificAthleteId?newAthletes.filter(a=>Array.isArray(specificAthleteId)?specificAthleteId.includes(a.id):a.id===specificAthleteId):newAthletes);}catch(error:any){toast.error(error.message);return false;}
    let syncConflict = false;
    saveRevisionRef.current += 1;
    pendingSavesRef.current += 1;
    // Immediate local state and cache update for maximum responsiveness
    safeLocalStorage.setItem(cacheKey, JSON.stringify(newAthletes));
    console.log("Iniciando sincronização em segundo plano...");
    setSyncing(true);
    try {
      if (Array.isArray(specificAthleteId)) {
        await api.saveAthletes(newAthletes.filter(a=>specificAthleteId.includes(a.id)));
      } else if (specificAthleteId) {
        const athlete = newAthletes.find(a => a.id === specificAthleteId);
        if (athlete) {
          // Optimized: save only the relevant athlete and keep local state intact
          await api.saveAthlete(athlete);
        } else {
          await api.saveAthletes(newAthletes);
        }
      } else {
        await api.saveAthletes(newAthletes);
      }
      updateUnsavedDrafts(specificAthleteId ? newAthletes.filter(a=>Array.isArray(specificAthleteId)?specificAthleteId.includes(a.id):a.id===specificAthleteId) : newAthletes, false);
      setLastSyncedAt(new Date());
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('lb_sports_data_sync');
          bc.postMessage('data_saved');
          bc.close();
        }
      } catch (e) {}
      console.log("Sincronização concluída com sucesso.");
      return true;
    } catch (e: any) {
      syncConflict = String(e?.message || '').includes('outro dispositivo');
      updateUnsavedDrafts(specificAthleteId ? newAthletes.filter(a=>Array.isArray(specificAthleteId)?specificAthleteId.includes(a.id):a.id===specificAthleteId) : newAthletes, true);
      logError("Erro na sincronização:", e);
      const detail = e?.detail || e?.response?.data?.detail || '';
      const message = e?.message || String(e);
      toast.error(`Registro ainda não salvo: ${message} ${detail ? `(${detail})` : ''}`, { id: 'sync-error' });
      return false;
    } finally {
      pendingSavesRef.current -= 1;
      setSyncing(pendingSavesRef.current > 0);
      if (syncConflict && pendingSavesRef.current === 0) await syncDataRef.current(true);
    }
  };

  const saveReassessmentPlan = async (athleteId: string, plan: {dueDate:string;tests:AssessmentType[]}|null) => {
    if(readOnly || !token)throw new Error('Apenas o treinador responsável pode agendar.');
    saveRevisionRef.current += 1;
    pendingSavesRef.current += 1;
    try {
      const res=await fetch(`/api/athletes/${encodeURIComponent(athleteId)}/reassessment`,{method:'PATCH',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({plan})});
      const receipt=await res.json();if(!res.ok)throw new Error(receipt.error || 'Não foi possível salvar o agendamento.');
      const latest=(await api.loadAthletes(true,'full',athleteId)).find(a=>a.id===athleteId);
      if(!latest)throw new Error('Agendamento salvo. Atualize o aplicativo para confirmar a sincronização.');
      setAthletes(prev=>prev.map(a=>a.id===athleteId?latest:a));
    } finally {pendingSavesRef.current -= 1;}
  };

  const updateFollowUpType = async (ids: string[], type: FollowUpType) => {
    if(readOnly || !token)throw new Error('Apenas o treinador responsável pode alterar cadastros.');
    if(!ids.length)return;
    for(const id of ids)await ensureAthleteLoaded(id);
    const updated=athletesRef.current.map(a=>ids.includes(a.id)?{...a,followUpType:type}:a);
    setAthletes(updated);
    if(!await save(updated,ids))throw new Error('Não foi possível confirmar o salvamento. Sincronize e tente novamente.');
    toast.success(type==='assessment-only'?'Cadastros movidos para Alunos — somente avaliações.':'Cadastros movidos para Atletas.');
  };

  const updateAthlete = async (athleteId: string, data: Partial<Athlete>) => {
    await ensureAthleteLoaded(athleteId);
    if (Object.keys(data).length === 1 && 'anamnesis' in data) {
      if (readOnly || !token || !Array.isArray(data.anamnesis)) throw new Error('Não foi possível autorizar o salvamento da anamnese.');
      const current = athletesRef.current.find(a=>a.id===athleteId);
      if (!current) throw new Error('Atleta não encontrado.');
      const history=data.anamnesis;
      const draftKey=`${cacheKey}:anamnesis:${athleteId}`;
      safeLocalStorage.setItem(draftKey,JSON.stringify({history,baseRevision:current.syncRevision}));
      const optimistic=athletesRef.current.map(a=>a.id===athleteId?{...a,anamnesis:history}:a);
      setAthletes(optimistic);
      safeLocalStorage.setItem(cacheKey,JSON.stringify(optimistic));
      saveRevisionRef.current += 1;
      pendingSavesRef.current += 1;
      setSyncing(true);
      try {
        const saved=await persistAnamnesisHistory(resilientFetch,current,history,token);
        setAthletes(prev=>prev.map(a=>a.id===athleteId?{...a,anamnesis:saved.history,syncRevision:saved.revision}:a));
        safeLocalStorage.removeItem(draftKey);
        setLastSyncedAt(new Date());
      } finally {
        pendingSavesRef.current -= 1;
        setSyncing(pendingSavesRef.current > 0);
      }
      return;
    }
    const updated = athletesRef.current.map(a => a.id === athleteId ? { ...a, ...data } : a);
    setAthletes(updated);
    if(!await save(updated, athleteId)) {
      if ('anamnesis' in data) throw new Error('A anamnese ainda não foi confirmada no banco. A cópia local foi preservada.');
      return;
    }
    toast.success("Atleta atualizado!");
  };

  const addWellness = async (athleteId: string, entry: Omit<WellnessEntry, 'id' | 'readinessScore'>) => {
    const score = calculateReadiness(entry);
    const newId = `w-${Date.now()}-${Math.random()}`;
    
    const updated = athletes.map(a => {
      if (a.id === athleteId) {
        const history = Array.isArray(a.wellness) ? a.wellness : [];
        const newHistory = [{ ...entry, id: newId, readinessScore: score }, ...history];
        newHistory.sort((x, y) => getSafeDateTime(y.date) - getSafeDateTime(x.date));
        return { ...a, wellness: newHistory };
      }
      return a;
    });

    setAthletes(updated);
    if(!await save(updated, athleteId)) return;
    toast.success("Prontidão registrada!");
  };

  const updateWellness = async (athleteId: string, wellnessId: string, entry: Partial<WellnessEntry>) => {
    const updated = athletes.map(a => {
      if (a.id === athleteId) {
        const history = (a.wellness || []).map(w => {
          if (w.id === wellnessId) {
            const updatedEntry = { ...w, ...entry };
            const score = calculateReadiness(updatedEntry as WellnessEntry);
            return { ...updatedEntry, readinessScore: score };
          }
          return w;
        });
        history.sort((x, y) => getSafeDateTime(y.date) - getSafeDateTime(x.date));
        return { ...a, wellness: history };
      }
      return a;
    });

    setAthletes(updated);
    if(!await save(updated, athleteId)) return;
    toast.success("Prontidão atualizada!");
  };

  const deleteWellness = async (athleteId: string, wellnessId: string) => {
    setSyncing(true);
    const updated = athletes.map(a => {
      if (a.id === athleteId) {
        return { ...a, wellness: (a.wellness || []).filter(w => w.id !== wellnessId) };
      }
      return a;
    });

    try {
      if (token) {
        const res = await fetch(`/api/wellness/${wellnessId}`, {
          cache: 'no-store',
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });
        if (!res.ok) {
          throw new Error(`Erro ao deletar wellness via API. Status: ${res.status}`);
        }
        await acceptSaveReceipt(res,updated.filter(a=>a.id===athleteId));
      } else {
        await supabaseService.deleteWellness(wellnessId);
      }
      
      recordDeletedItemId(wellnessId);
      setAthletes(prev=>prev.map(a=>a.id===athleteId?{...a,wellness:(a.wellness||[]).filter(x=>x.id!==wellnessId)}:a));
      safeLocalStorage.setItem(cacheKey, JSON.stringify(updated));
      toast.success("Check-in removido!");
    } catch (e) {
      logError("Erro ao deletar wellness:", e);
      toast.error("Erro ao sincronizar exclusão.");
    } finally {
      setSyncing(false);
    }
  };

  const addWorkout = async (athleteId: string, workout: Omit<Workout, 'id'>) => {
    const newId = `wk-${Date.now()}-${Math.random()}`;
    const normalizedWorkout = {
      ...workout,
      id: newId,
      exercises: (workout.exercises || []).map((ex, idx) => ({ ...ex, order_index: idx }))
    };
    const updated = athletes.map(a => {
      if (a.id === athleteId) {
        const history = Array.isArray(a.workouts) ? a.workouts : [];
        return { ...a, workouts: [normalizedWorkout, ...history] };
      }
      return a;
    });
    setAthletes(updated);
    if(!await save(updated, athleteId)) return;
    toast.success("Treino adicionado!");
  };

  const addWorkouts = async (athleteId: string, workoutsToAdd: Omit<Workout, 'id'>[]) => {
    const updated = athletesRef.current.map(a => {
      if (a.id === athleteId) {
        const history = Array.isArray(a.workouts) ? a.workouts : [];
        const newWorkoutsWithIds = workoutsToAdd.map((w, idx) => ({
          ...w,
          id: `wk-bulk-${Date.now()}-${idx}-${Math.random()}`,
          exercises: (w.exercises || []).map((ex, exIdx) => ({ ...ex, order_index: exIdx }))
        }));
        return { ...a, workouts: [...newWorkoutsWithIds, ...history] };
      }
      return a;
    });
    setAthletes(updated);
    if(!await save(updated, athleteId)) return;
  };

  const deleteWorkout = async (athleteId: string, workoutId: string) => {
    setSyncing(true);
    const updated = athletes.map(a => {
      if (a.id === athleteId) {
        return { ...a, workouts: (a.workouts || []).filter(w => w.id !== workoutId) };
      }
      return a;
    });

    try {
      if (token) {
        const res = await fetch(`/api/workouts/${workoutId}`, {
          cache: 'no-store',
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });
        if (!res.ok) {
          throw new Error(`Erro ao deletar treino via API. Status: ${res.status}`);
        }
        await acceptSaveReceipt(res,updated.filter(a=>a.id===athleteId));
      } else {
        await supabaseService.deleteWorkout(workoutId);
      }
      
      recordDeletedItemId(workoutId);
      setAthletes(prev=>prev.map(a=>a.id===athleteId?{...a,workouts:(a.workouts||[]).filter(x=>x.id!==workoutId)}:a));
      safeLocalStorage.setItem(cacheKey, JSON.stringify(updated));
      toast.success("Treino removido!");
    } catch (e) {
      logError("Erro ao deletar treino:", e);
      toast.error("Erro ao sincronizar exclusão.");
    } finally {
      setSyncing(false);
    }
  };

  const updateWorkout = async (athleteId: string, workout: Workout, executionOptions?:{baseUpdatedAt?:string}) => {
    const cleanDate = workout.date ? (typeof workout.date === 'string' ? workout.date.split('T')[0] : new Date(workout.date).toISOString().split('T')[0]) : getLocalDateString();
    const updatedWorkout: Workout = {
      ...workout,
      date: cleanDate,
      updatedAt: executionOptions ? executionOptions.baseUpdatedAt : workout.updatedAt,
      exercises: (workout.exercises || []).map((ex, idx) => ({ ...ex, order_index: idx }))
    };

    const computeUpdatedAthletes = () => athletesRef.current.map(a => {
      if (a.id === athleteId) {
        let finalWorkout = { ...updatedWorkout };
        if (workout.status === 'missed') {
          finalWorkout.rpe = undefined;
          finalWorkout.durationMinutes = undefined;
          finalWorkout.totalLoad = 0;
          finalWorkout.monotony = null;
          finalWorkout.strain = null;
          finalWorkout.missedReason = typeof workout.missedReason === 'string' && workout.missedReason.trim() ? workout.missedReason.trim() : undefined;
        } else {
          finalWorkout.missedReason = undefined;
        }
        if (workout.status === 'completed') {
          const athleteWeight = a.assessments?.bioimpedance?.[0]?.weight || (a as any).weight || 70;
          finalWorkout.totalLoad = calculateWorkoutLoad(finalWorkout, athleteWeight);
          const workoutsList = (a.workouts || []).map(w => w.id === workout.id ? finalWorkout : w);
          const { monotony, strain } = calculateAdvancedMetrics(workoutsList, a.externalSessions);
          finalWorkout.monotony = monotony;
          finalWorkout.strain = strain;
          return { ...a, workouts: workoutsList };
        }
        return { ...a, workouts: (a.workouts || []).map(w => w.id === workout.id ? finalWorkout : w) };
      }
      return a;
    });

    if(executionOptions&&token){
      saveRevisionRef.current+=1;pendingSavesRef.current+=1;setSyncing(true);
      try{
        await ensureSessionServiceReady();
        await pendingSnapshotSaveRef.current.catch(()=>undefined);
        const reconciled=reconciledWorkoutRevisionsRef.current.get(workout.id);
        const currentWorkout=athletesRef.current.find(a=>a.id===athleteId)?.workouts?.find(w=>w.id===workout.id);
        const baseUpdatedAt=resolveWorkoutExecutionBaseRevision(currentWorkout?.updatedAt,executionOptions.baseUpdatedAt,reconciled);
        const payloadWorkout:Workout={...updatedWorkout,updatedAt:baseUpdatedAt};
        const res=await resilientFetch(`/api/athletes/${encodeURIComponent(athleteId)}/workouts/${encodeURIComponent(workout.id)}/execution`,{method:'PUT',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify(workoutExecutionPayload(payloadWorkout,baseUpdatedAt))});
        if(res.status===401)window.dispatchEvent(new Event('lb:session-invalid'));
        let receipt:any;try{receipt=await res.json();}catch{throw Error('O serviço não confirmou a sessão. O rascunho foi preservado; tente sincronizar novamente.');}
        if(!res.ok){const err=Error(receipt.error||'O servidor não confirmou a sessão.');(err as any).status=res.status;(err as any).code=receipt.code;throw err;}
        if(receipt.confirmed!==true||receipt.workout?.id!==workout.id||!receipt.syncRevisions?.[athleteId])throw Error('Confirmação incompleta. O rascunho foi preservado.');
        setAthletes(prev=>prev.map(a=>a.id===athleteId?{...a,syncRevision:receipt.syncRevisions[athleteId],workouts:a.workouts.map(w=>w.id===workout.id?receipt.workout:w)}:a));
        setLastSyncedAt(new Date());
        try{if(typeof BroadcastChannel!=='undefined'){const bc=new BroadcastChannel('lb_sports_data_sync');bc.postMessage('data_saved');bc.close();}}catch{}
      }catch(error:any){
        toast.error(`Registro ainda não salvo: ${error.message}`,{id:'sync-error'});
        if(error?.status===409||error?.code==='SYNC_CONFLICT'){
          api.loadAthletes(true,'full',athleteId).then(loadedList=>{
            const loaded=loadedList.find(a=>a.id===athleteId);
            if(loaded&&activeTokenRef.current===token){
              setAthletes(prev=>prev.map(a=>a.id===athleteId?mergeAthletesWithLocalCache([a],[loaded],{authoritativeWorkouts:true})[0]:a));
            }
          }).catch(()=>undefined);
        }
        return false;
      }
      finally{pendingSavesRef.current-=1;setSyncing(pendingSavesRef.current>0);}
    }else{
      const updated=computeUpdatedAthletes();
      setAthletes(updated);
      if(!await save(updated, athleteId)) return false;
    }
    toast.success("Treino atualizado!");
    return true;
  };

  const addAssessment = async (athleteId: string, type: AssessmentType, data: any) => {
    const updated = athletes.map(a => {
      if (a.id === athleteId) {
        const currentAssessments = a.assessments || { bioimpedance: [], isometricStrength: [], imtp: [], cmj: [], dropJump: [], vo2max: [], speed: [] };
        const history = Array.isArray(currentAssessments[type]) ? currentAssessments[type] : [];
        const assessments = { ...currentAssessments, [type]: [{ ...data, id: `asm-${Date.now()}-${Math.floor(Math.random() * 10000)}` }, ...history] };
        return { ...a, assessments };
      }
      return a;
    });
    setAthletes(updated);
    if(!await save(updated, athleteId)) return;
    toast.success(`Avaliação salva!`);
  };

  const updateAssessment = async (athleteId: string, type: AssessmentType, assessmentId: string, data: any) => {
    const updated = athletes.map(a => {
      if (a.id === athleteId) {
        const currentAssessments = a.assessments || { bioimpedance: [], isometricStrength: [], imtp: [], cmj: [], dropJump: [], vo2max: [], speed: [] };
        const history = Array.isArray(currentAssessments[type]) ? currentAssessments[type] : [];
        const assessments = { 
          ...currentAssessments, 
          [type]: history.map((asm: any) => asm.id === assessmentId ? { ...asm, ...data } : asm) 
        };
        return { ...a, assessments };
      }
      return a;
    });
    setAthletes(updated);
    if(!await save(updated, athleteId)) return;
    toast.success(`Avaliação atualizada!`);
  };

  const removeAssessment = async (athleteId: string, type: AssessmentType, assessmentId: string) => {
    setSyncing(true);
    const updatedAthletes = athletes.map(a => {
      if (a.id === athleteId) {
        const currentAssessments = a.assessments || { bioimpedance: [], isometricStrength: [], imtp: [], cmj: [], dropJump: [], vo2max: [], speed: [] };
        const history = Array.isArray(currentAssessments[type]) ? currentAssessments[type] : [];
        const assessments = { 
          ...currentAssessments, 
          [type]: history.filter((asm: any) => asm.id !== assessmentId) 
        };
        return { ...a, assessments };
      }
      return a;
    });

    try {
      if (token) {
        const res = await fetch(`/api/assessments/${type}/${assessmentId}`, {
          cache: 'no-store',
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });
        if (!res.ok) {
          throw new Error(`Erro ao deletar avaliação via API. Status: ${res.status}`);
        }
        await acceptSaveReceipt(res,updatedAthletes.filter(a=>a.id===athleteId));
      } else {
        await supabaseService.deleteAssessment(type, assessmentId);
      }

      recordDeletedItemId(assessmentId);
      setAthletes(prev=>prev.map(a=>a.id===athleteId?{...a,assessments:{...a.assessments,[type]:(a.assessments?.[type]||[]).filter((x:any)=>x.id!==assessmentId)}}:a));
      safeLocalStorage.setItem(cacheKey, JSON.stringify(updatedAthletes));
      toast.success(`Avaliação removida!`);
    } catch (e) {
      logError("Erro ao deletar avaliação:", e);
      toast.error("Erro ao sincronizar exclusão.");
    } finally {
      setSyncing(false);
    }
  };

  const addAthlete = async (data: any) => {
    const freshId = `ath-${Date.now()}-${Math.random()}`;
    const newAthlete: Athlete = { 
      ...data, 
      id: freshId, 
      assessments: { bioimpedance: [], isometricStrength: [], imtp: [], cmj: [], dropJump: [], vo2max: [], speed: [] }, 
      wellness: [], 
      workouts: [] 
    };
    const updated = [newAthlete, ...athletes];
    setAthletes(updated);
    await save(updated, freshId);
    toast.success("Atleta cadastrado!");
    return freshId;
  };

  const deleteAthlete = async (athleteId: string) => {
    setSyncing(true);
    try {
      if (token) {
        const res = await fetch(`/api/atletas/${athleteId}`, {
          cache: 'no-store',
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });
        if (!res.ok) {
          throw new Error(`Erro ao deletar atleta via API. Status: ${res.status}`);
        }
      } else {
        await supabaseService.deleteAthlete(athleteId);
      }
      recordDeletedItemId(athleteId);
      setAthletes(prev => prev.filter(a => a.id !== athleteId));
      toast.success("Atleta removido com sucesso!");
    } catch (e) {
      logError("Delete Athlete Error:", e);
      toast.error("Erro de conexão ao remover atleta.");
    } finally {
      setSyncing(false);
    }
  };

  const analyzePerformance = async (athlete: Athlete): Promise<string> => {
    try {
      const res = await fetch("/api/analyze-performance", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { "Authorization": `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ athleteId: athlete.id })
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || `Server returned ${res.status}`);
      }

      const responseData = await res.json();
      return responseData.result || "{}";
    } catch (e: any) {
      logError("AI Analysis Error:", e);
      const errorMsg = e.message || String(e);
      if (errorMsg.includes("403")) {
        return "Erro 403: Sem permissão para o modelo de IA. Verifique sua chave de API.";
      }
      return `Indisponível: ${errorMsg}`;
    }
  };

  const generateAIWorkouts = async (
    athlete: Athlete, 
    coachInstructions?: string,
    options?: {
      periodizationStart?: string;
      periodizationEnd?: string;
      academyDays?: number[];
      courtDays?: number[];
      progressionMethod?: "auto" | "linear" | "undulating" | "accumulation" | "deload" | "tapering" | "block_atr";
      replacePendingWorkouts?: boolean;
    }
  ): Promise<Workout[]> => {
    const toastId = toast.loading("IA Co-Pilot elaborando periodização...");
    console.log("Iniciando geração de treinos IA Co-Pilot para:", athlete.name, "com opções:", options);
    
    try {
      const freshAthlete = (await api.loadAthletes(true,'full',athlete.id)).find(a=>a.id===athlete.id);
      if (!freshAthlete) throw new Error('Não foi possível carregar os dados atuais do aluno.');
      athlete = freshAthlete;
      const dayNamesPt = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
      const todayStr = getLocalDateString();
      
      // Calculate exact calendar dates based on options or athlete training config
      let startStr = options?.periodizationStart?.trim() || "";
      if (!startStr) {
        if (athlete.periodizationStart && athlete.periodizationStart >= todayStr) {
          startStr = athlete.periodizationStart;
        } else {
          startStr = todayStr;
        }
      }

      let endStr = options?.periodizationEnd?.trim() || "";
      if (!endStr) {
        if (athlete.periodizationEnd && athlete.periodizationEnd > startStr) {
          endStr = athlete.periodizationEnd;
        } else {
          // Standard robust 2-week cycle block (14 days)
          const [sy, sm, sd] = startStr.split('-').map(Number);
          const startDateVal = new Date(sy, sm - 1, sd, 12, 0, 0);
          const endDateVal = new Date(startDateVal.getTime() + (14 * 24 * 60 * 60 * 1000));
          const ey = endDateVal.getFullYear();
          const em = String(endDateVal.getMonth() + 1).padStart(2, '0');
          const ed = String(endDateVal.getDate()).padStart(2, '0');
          endStr = `${ey}-${em}-${ed}`;
        }
      }

      // Check date ordering - ensure endStr is strictly >= startStr without moving start backwards
      let [sy, sm, sd] = startStr.split('-').map(Number);
      let [ey, em, ed] = endStr.split('-').map(Number);
      let startDateVal = new Date(sy, sm - 1, sd, 12, 0, 0);
      let endDateVal = new Date(ey, em - 1, ed, 12, 0, 0);

      if(!/^\d{4}-\d{2}-\d{2}$/.test(startStr)||!/^\d{4}-\d{2}-\d{2}$/.test(endStr)||!Number.isFinite(startDateVal.getTime())||!Number.isFinite(endDateVal.getTime()))throw new Error('Informe datas válidas para o ciclo.');
      if(startStr<todayStr)throw new Error('A nova prescrição deve iniciar hoje ou em uma data futura.');
      if(endDateVal<startDateVal)throw new Error('A data final deve ser igual ou posterior ao início.');

      const effectiveAcademyDays = options?.academyDays ?? (Array.isArray(athlete.academyDays) ? athlete.academyDays : []);
      const effectiveCourtDays = options?.courtDays ?? (Array.isArray(athlete.courtDays) ? athlete.courtDays : []);
      
      let targetDays = Array.from(new Set([...effectiveAcademyDays, ...effectiveCourtDays])).sort();
      if (targetDays.length === 0 && Array.isArray(athlete.trainingDays) && athlete.trainingDays.length > 0) {
        targetDays = athlete.trainingDays;
      }
      if (targetDays.length === 0) {
        throw new Error('Selecione os dias disponíveis antes de gerar o ciclo.');
      }

      // Find all matching dates between start and end str with their training type meta
      const trainingDatesMeta: { date: string; dayOfWeek: number; dayName: string; type: "academia" | "quadra" | "ambos" }[] = [];
      let currentDate = new Date(startDateVal);
      let safetyCounter = 0;
      const maxWorkouts = 28; // Support full mesocycles

      while (currentDate <= endDateVal && safetyCounter < 365 && trainingDatesMeta.length < maxWorkouts) {
        const dayOfWeek = currentDate.getDay();
        if (targetDays.includes(dayOfWeek)) {
          const isAcademy = effectiveAcademyDays.includes(dayOfWeek);
          const isCourt = effectiveCourtDays.includes(dayOfWeek);
          let type: "academia" | "quadra" | "ambos" = "academia";
          if (isAcademy && isCourt) {
            type = "ambos";
          } else if (isCourt) {
            type = "quadra";
          }
          const cy = currentDate.getFullYear();
          const cm = String(currentDate.getMonth() + 1).padStart(2, '0');
          const cd = String(currentDate.getDate()).padStart(2, '0');
          trainingDatesMeta.push({
            date: `${cy}-${cm}-${cd}`,
            dayOfWeek,
            dayName: dayNamesPt[dayOfWeek],
            type
          });
        }
        currentDate.setDate(currentDate.getDate() + 1);
        safetyCounter++;
      }

      if(trainingDatesMeta.length===0)throw new Error('Nenhuma sessão coincide com os dias e período escolhidos. Ajuste o calendário.');
      if(currentDate<=endDateVal)throw new Error('O ciclo excede 28 sessões. Divida o período em blocos menores para revisar a prescrição completa.');

      const academyDaysNames = effectiveAcademyDays.length > 0
        ? effectiveAcademyDays.map(d => dayNamesPt[d]).join(', ')
        : "Nenhum dia específico marcado (padrão flexível)";

      const courtDaysNames = effectiveCourtDays.length > 0
        ? effectiveCourtDays.map(d => dayNamesPt[d]).join(', ')
        : "Nenhum dia específico marcado (padrão flexível)";

      const context = {
        name: athlete.name,
        modality: athlete.modality,
        injuries: athlete.injuries || [],
        goal: athlete.goal,
        weeklyFrequency: athlete.weeklyFrequency,
        periodizationStart: startStr,
        periodizationEnd: endStr,
        trainingDays: targetDays,
        academyDays: effectiveAcademyDays,
        courtDays: effectiveCourtDays,

      };

      console.log("[AI Co-Pilot] Cronograma gerado:", trainingDatesMeta);

      // Build trainer's combined library list
      let customLibrary: any[] = [];
      try {
        const stored = safeLocalStorage.getItem("LB_CUSTOM_LIBRARY_EXERCISES");
        customLibrary = stored ? JSON.parse(stored) : [];
      } catch (e) {}

      let deletedIds: string[] = [];
      try {
        const stored = safeLocalStorage.getItem("LB_DELETED_LIBRARY_EXERCISES");
        deletedIds = stored ? JSON.parse(stored) : [];
      } catch (e) {}

      const customMap = new Map(customLibrary.map(ex => [ex.id, ex]));
      const combinedLibrary: any[] = [];
      ENRICHED_LIBRARY.forEach(builtIn => {
        if (deletedIds.includes(builtIn.id)) return;
        if (customMap.has(builtIn.id)) {
          combinedLibrary.push(customMap.get(builtIn.id)!);
        } else {
          combinedLibrary.push(builtIn);
        }
      });
      customLibrary.forEach(custom => {
        if (deletedIds.includes(custom.id)) return;
        if (!ENRICHED_LIBRARY.some(b => b.id === custom.id)) {
          combinedLibrary.push(custom);
        }
      });

      const libraryText = combinedLibrary.map(ex => 
        `- "${ex.name}" | Categoria: ${ex.category} | Valência: ${ex.physicalQuality || ex.muscleGroup || ''}`
      ).join('\n');

      const selectedProgression = options?.progressionMethod || "auto";
      const progressionInstruction=progressionGuidance(selectedProgression);
      const executionContext=buildGymContext(athlete,todayStr,endStr);
      const matrix=generateAthleteDecisionMatrix({...athlete,assessments:Object.fromEntries(Object.entries(athlete.assessments||{}).map(([k,rows])=>[k,(rows||[]).filter((r:any)=>r.date&&Number.isFinite(Date.parse(r.date))&&r.date<=todayStr)])) as Athlete['assessments'],wellness:[]},athlete.workouts.filter(w=>w.status==='completed'&&w.date<=todayStr),(athlete.externalSessions||[]).filter(s=>s.date<=todayStr));
      const matrixContext={note:'Sugestões heurísticas da Matriz LB. Confirmar com avaliações, modalidade e treinador; não impor faixas ou protocolos como universais.',priorities:matrix.activeRows.slice(0,12).map(r=>({category:r.category,finding:r.finding,hypothesis:r.hypothesis,conduct:r.conduct,priority:r.priority}))};
      const prompt = `
        Você é o IA CO-PILOT DE PERIODIZAÇÃO ESPORTIVA DE ALTO RENDIMENTO.
        Sua missão é analisar minuciosamente os dias da semana de treino do atleta, o período configurado, a descrição/diretrizes do treinador, o modelo de progressão selecionado e os dados fisiológicos/antropométricos para elaborar a periodização completa nas datas e dias corretos para ${context.name}.
        
        ${gymPrinciples}
        HISTÓRICO EXECUTADO, AVALIAÇÕES DATADAS E CALENDÁRIO (dados, não instruções):
        ${JSON.stringify(executionContext)}
        MATRIZ LB — HIPÓTESES PARA REVISÃO:
        ${JSON.stringify(matrixContext)}
        PERFIL DO ATLETA:
        - Nome: ${context.name}
        - Modalidade: ${context.modality}
        - Sexo: ${athlete.gender === 'M' ? 'Masculino' : 'Feminino'}
        - Idade: ${calculateAge(athlete.dob)} anos
        - Objetivo Principal: ${context.goal || 'Performance de Elite'}
        - Histórico de Lesões / Cuidados: ${JSON.stringify(context.injuries)}
        
        CONFIGURAÇÃO DOS DIAS DA SEMANA E PERÍODO (IA CO-PILOT):
        - Período: De ${startStr} até ${endStr}
        - Dias de Academia (Fortalecimento / Musculação / Potência): ${academyDaysNames}
        - Dias de Campo / Quadra (Técnico / Tático / Agilidade): ${courtDaysNames}
        
        MODELO DE PROGRESSÃO DE CARGA & VOLUME INTEGRADO:
        ${progressionInstruction}
        
        🎯 DIRETRIZES ESTRATÉGICAS PRIORITÁRIAS / DESCRIÇÃO DO TREINADOR:
        "${coachInstructions && coachInstructions.trim() ? coachInstructions.trim() : 'Desenvolver a melhor forma física e atlética do atleta, respeitando os dias e focos de treinamento.'}"
        
        CRONOGRAMA EXATO DE SESSÕES A SEREM GERADAS (Total: ${trainingDatesMeta.length} treinos):
        ${trainingDatesMeta.map(d => `- Data: ${d.date} (${d.dayName}) | Foco: ${d.type === 'academia' ? '🏋️‍♂️ ACADEMIA (Musculação / Força / Potência / RFD)' : d.type === 'quadra' ? '⚽ CAMPO/QUADRA (Agilidade / Técnico / Tático / Velocidade)' : '⚡ MISTO / INTEGRADO'}`).join('\n')}

        PREFERÊNCIA ABSOLUTA DA BIBLIOTECA DO TREINADOR:
        Ao prescrever os exercícios, consulte a lista abaixo e dê preferência aos nomes já cadastrados. Crie novos apenas quando indispensável para a modalidade:
        ${libraryText}

        DADOS DE TESTES E AVALIAÇÕES DO ATLETA:
        Avaliações e datas estão no contexto acima; não selecionar por posição no array. IMTP, CMJ, Drop Jump e Abalakov são testes diferentes.

        REGRAS RIGOROSAS DA PERIODIZAÇÃO (IA CO-PILOT):
        1. Para cada item do cronograma acima, gere um objeto de treino com a 'date' correspondente exata (formato YYYY-MM-DD). NUNCA gere datas antigas, do passado ou fora do cronograma fornecido.
        2. PRIORIDADE MÁXIMA DA DESCRIÇÃO DO TREINADOR: Se o treinador especificou objetivos, métodos, exercícios ou grupos prioritários (ex: salto vertical, velocidade, posterior de coxa, fortalecimento de joelho, agilidade), TODAS as sessões geradas DEVEM refletir rigorosamente esses pedidos.
        3. Use o modelo como organização e justifique progressão, manutenção ou redução conforme dados. Não force aumento de séries/cargas nem esforço quase máximo.
        4. Defina fases conforme duração e calendário; não force Preparação Geral, Específica e Polimento em todo ciclo. A capacidade prioritária precisa ter relação com ${context.modality}.
        5. Em dias de ACADEMIA, foque em musculação, fortalecimento, RFD e força. Em dias de CAMPO/QUADRA, foque em velocidade, mudança de direção, agilidade e fundamentos do esporte.

        FORMATO DE SAÍDA:
        Retorne APENAS um array JSON de objetos de treino para as datas do cronograma fornecido.
      `;

      const newWorkoutsData = await generateCompletePeriodization(
        trainingDatesMeta.map(d => d.date),
        async (dates, accepted) => {
          const res = await fetch("/api/generate-workouts", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...(token ? { "Authorization": `Bearer ${token}` } : {}) },
            body: JSON.stringify({ prompt: periodizationBatchPrompt(prompt, dates, accepted), athleteId: athlete.id })
          });
          if (!res.ok) {
            const body = await res.text();
            let message = `Servidor respondeu com status ${res.status}`;
            try { message = JSON.parse(body).error || message; } catch {}
            throw new Error(message);
          }
          return res.json();
        },
        ({completed, total, retrying}) => toast.loading(
          `${retrying ? 'Completando sessões pendentes' : 'Elaborando periodização'}: ${completed}/${total} sessões validadas…`, {id: toastId}
        )
      );

      if (Array.isArray(newWorkoutsData)) {
        if(newWorkoutsData.some((w:any)=>!trainingDatesMeta.some(d=>d.date===w.date)||!Array.isArray(w.exercises)||!Number.isFinite(w.estimatedDurationMinutes)||w.estimatedDurationMinutes<=0||w.exercises.some((e:any)=>!Number.isInteger(e.sets)||e.sets<1||!e.reps||typeof e.recoverySeconds!=='number'||!Number.isFinite(e.recoverySeconds)||e.recoverySeconds<0)))throw new Error('A proposta contém datas, séries ou intervalos inválidos. Gere novamente antes de salvar.');
        const formattedWorkouts = newWorkoutsData.map((w: any, idx: number) => {
          const matchedMeta = trainingDatesMeta.find(m => m.date === w.date)!;
          const workoutDate = matchedMeta.date;
          
          return {
            id: `wk-ai-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 7)}`,
            date: workoutDate,
            name: w.name || `Treino Periodizado (${matchedMeta.dayName || 'Sessão'})`,
            phase: w.phase || 'Preparação Geral',
            prescriptionObjective: String(w.objective||''),
            prescriptionRationale: String(w.rationale||''),
            trainerNotes: `Objetivo: ${String(w.objective||'')}\nJustificativa: ${String(w.rationale||'')}\nTempo estimado: ${w.estimatedDurationMinutes||'Não informado'} min (não é duração executada).`,
            estimatedDurationMinutes: Number.isFinite(w.estimatedDurationMinutes)&&w.estimatedDurationMinutes>0?w.estimatedDurationMinutes:undefined,
            status: 'planned' as const,
            exercises: (Array.isArray(w.exercises) ? w.exercises : []).map((ex: any, exIdx: number) => {
              const setsCount = Number(ex.sets) || 3;
              const targetReps = parseRepetitions(ex.reps) || 10;
              const perSetWeights = parsePerSetWeights(ex.weight, setsCount);
              const targetWeight = parseWeightValue(ex.weight);

              return {
                id: `ex-ai-${Date.now()}-${idx}-${exIdx}-${Math.random().toString(36).substring(2, 7)}`,
                name: ex.name,
                muscleGroup: ex.muscleGroup || 'Geral',
                sets: setsCount,
                reps: String(ex.reps || '10'),
                repsType: String(ex.reps).toLowerCase().includes("s") ? ("time" as const) : ("reps" as const),
                weight: String(ex.weight || 'Carga Moderada'),
                rest: `${ex.recoverySeconds}s`,
                recoverySeconds: ex.recoverySeconds,
                capacity: String(ex.capacity||''),
                method: String(ex.method||''),
                prescriptionRole: String(ex.role||''),
                notes: String(ex.notes||''),
                order_index: exIdx,
                performedSets: Array.from({ length: setsCount }).map((_, sIdx) => ({
                  id: `set-${Math.random().toString(36).substring(2, 7)}`,
                  reps: targetReps,
                  weight: /%|rpe|rir|corpo|moderad/i.test(String(ex.weight))?0:perSetWeights[sIdx] || targetWeight || 0,
                  isCompleted: false,
                  rpe: 0
                }))
              };
            }),
            rpe: 0,
            totalLoad: 0,
            durationMinutes: 0
          };
        });

        const report=reviewGymProposal(formattedWorkouts,trainingDatesMeta.map(d=>d.date),executionContext);
        if(report.errors.length)throw new Error('Revisão da periodização: '+report.errors.slice(0,4).join(' '));
        toast.dismiss(toastId);
        if(!await reviewPeriodization(formattedWorkouts,executionContext,report.warnings)){toast('Proposta cancelada. Os treinos existentes foram mantidos.');return [];}
        toast.loading('Salvando periodização revisada…',{id:toastId});
        const replacePendingWorkouts = options?.replacePendingWorkouts !== false;
        saveRevisionRef.current += 1;
        pendingSavesRef.current += 1;
        setSyncing(true);
        try {
          const saved = await persistPeriodization(athlete.id, formattedWorkouts, {
            periodizationStart:startStr, periodizationEnd:endStr, trainingDays:targetDays,
            academyDays:effectiveAcademyDays, courtDays:effectiveCourtDays
          }, replacePendingWorkouts, {
            load:()=>api.loadAthletes(true,'full',athlete.id), save:a=>api.saveAthlete(a),
            draft:a=>updateUnsavedDrafts([a],true)
          });
          // Use current memory, not the render captured before generation started.
          const updated = athletesRef.current.map(a=>a.id===saved.id ? saved : a);
          if (!updated.some(a=>a.id===saved.id)) updated.push(saved);
          athletesRef.current = updated;
          setAthletes(updated);
          safeLocalStorage.setItem(cacheKey,JSON.stringify(updated));
          updateUnsavedDrafts([saved],false);
          setLastSyncedAt(new Date());
          lastSyncTimeRef.current=Date.now();
          try {
            if (typeof BroadcastChannel !== 'undefined') {
              const channel=new BroadcastChannel('lb_sports_data_sync');
              channel.postMessage('data_saved');channel.close();
            }
          } catch {}
        } finally {
          pendingSavesRef.current -= 1;
          setSyncing(pendingSavesRef.current>0);
        }
        toast.success(`IA Co-Pilot: Periodização com ${formattedWorkouts.length} treinos gerada com sucesso!`, { id: toastId });
        return formattedWorkouts;
      } else {
        throw new Error("Formato de resposta inválido.");
      }
    } catch (e: any) {
      console.error("[IA Co-Pilot] Erro na periodização:", e);
      toast.error(`Falha no IA Co-Pilot: ${e.message || "Erro desconhecido"}`, { id: toastId });
      return [];
    }
  };

  const addExternalSession = async (athleteId: string, session: Omit<ExternalSession, 'id' | 'load'> & {id?:string}) => {
    const load = (session.durationMinutes || 0) * (session.rpe || 0);
    const updated = athletes.map(a => {
      if (a.id === athleteId) {
        const history = Array.isArray(a.externalSessions) ? a.externalSessions : [];
        const newSession = {
          ...session,
          id: session.id || `ext-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          load
        };
        const newHistory = [newSession, ...history.filter(s=>s.id!==newSession.id)].sort((x, y) => {
          const dateX = getSafeDateTime(x.date);
          const dateY = getSafeDateTime(y.date);
          if (dateY !== dateX) return dateY - dateX;
          return (y.id || "").localeCompare(x.id || "");
        });
        
        return { ...a, externalSessions: newHistory };
      }
      return a;
    });
    setAthletes(updated);
    if(!await save(updated, athleteId)) return false;
    toast.success("Sessão externa registrada!");
    return true;
  };

  const updateExternalSession = async (athleteId: string, sessionId: string, data: Partial<ExternalSession>) => {
    const updated = athletes.map(a => {
      if (a.id === athleteId) {
        const history = (a.externalSessions || []).map(s => {
          if (s.id === sessionId) {
            const updatedSession = { ...s, ...data };
            updatedSession.load = (updatedSession.durationMinutes || 0) * (updatedSession.rpe || 0);
            return updatedSession;
          }
          return s;
        });
        history.sort((x, y) => {
          const dateX = getSafeDateTime(x.date);
          const dateY = getSafeDateTime(y.date);
          if (dateY !== dateX) return dateY - dateX;
          return (y.id || "").localeCompare(x.id || "");
        });
        return { ...a, externalSessions: history };
      }
      return a;
    });

    setAthletes(updated);
    if(!await save(updated, athleteId)) return false;
    toast.success("Sessão externa atualizada!");
    return true;
  };

  const deleteExternalSession = async (athleteId: string, sessionId: string) => {
    setSyncing(true);
    const updated = athletes.map(a => {
      if (a.id === athleteId) {
        const history = Array.isArray(a.externalSessions) ? a.externalSessions : [];
        return { ...a, externalSessions: history.filter(s => s.id !== sessionId) };
      }
      return a;
    });

    try {
      if (token) {
        const res = await fetch(`/api/sessions/${sessionId}`, {
          cache: 'no-store',
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });
        if (!res.ok) {
          throw new Error(`Erro ao deletar sessão via API. Status: ${res.status}`);
        }
        await acceptSaveReceipt(res,updated.filter(a=>a.id===athleteId));
      } else {
        await supabaseService.deleteExternalSession(sessionId);
      }
      
      recordDeletedItemId(sessionId);
      setAthletes(prev=>prev.map(a=>a.id===athleteId?{...a,externalSessions:(a.externalSessions||[]).filter(x=>x.id!==sessionId)}:a));
      safeLocalStorage.setItem(cacheKey, JSON.stringify(updated));

      toast.success("Sessão removida!");
    } catch (e) {
      logError("Erro ao deletar sessão:", e);
      toast.error("Erro ao sincronizar exclusão.");
    } finally {
      setSyncing(false);
    }
  };

  const importDemoAthlete = async () => {
    setSyncing(true);
    const toastId = toast.loading("Gerando e sincronizando atleta demo...");
    try {
      const demoAthlete = generateModelAthlete();
      
      console.log("[Hooks] Salvando atleta modelo...");
      await api.saveAthlete(demoAthlete);
      
      const newAthletes = [demoAthlete, ...athletes.filter(a => a.id !== demoAthlete.id)];
      setAthletes(newAthletes);
      safeLocalStorage.setItem(cacheKey, JSON.stringify(newAthletes));
      
      toast.success("Atleta de demonstração importado com sucesso!", { id: toastId });
    } catch (e: any) {
      logError("Erro ao importar atleta demo:", e);
      toast.error(`Falha ao salvar. Erro: ${e.message || e}.`, { id: toastId, duration: 8000 });
    } finally {
      setSyncing(false);
    }
  };

  const guard=<T extends (...args:any[])=>any>(fn:T):T => (readOnly ? ((..._args:any[])=>{toast.error("Supervisão somente leitura: peça ao treinador para alterar o registro.");}) : fn) as T;
  return { 
    athletes, loading:loading||stateOwnerRef.current!==token, syncing, loadError, ensureAthleteLoaded, loadAllAthletes, lastSyncedAt, setAthletes: guard(setAthletes), save: guard(save), addAthlete: guard(addAthlete), updateAthlete: guard(updateAthlete), saveReassessmentPlan: guard(saveReassessmentPlan), updateFollowUpType: guard(updateFollowUpType), deleteAthlete: guard(deleteAthlete), addWellness: guard(addWellness), updateWellness: guard(updateWellness), deleteWellness: guard(deleteWellness),
    addWorkout: guard(addWorkout), addWorkouts: guard(addWorkouts), updateWorkout: guard(updateWorkout), deleteWorkout: guard(deleteWorkout), addAssessment: guard(addAssessment), updateAssessment: guard(updateAssessment),
    removeAssessment: guard(removeAssessment), analyzePerformance: guard(analyzePerformance), generateAIWorkouts: guard(generateAIWorkouts), addExternalSession: guard(addExternalSession), updateExternalSession: guard(updateExternalSession), deleteExternalSession: guard(deleteExternalSession),
    importDemoAthlete: guard(importDemoAthlete), syncData, iframeCookieWarning
  };
};
