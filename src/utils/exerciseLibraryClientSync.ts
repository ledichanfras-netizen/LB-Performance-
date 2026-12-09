import { ENRICHED_LIBRARY, EnrichedExercise } from '../data/exercises';
import { fetchWithDeadline } from './requestDeadline';
import {
  dedupeCustomExercises,
  dedupeDeletedIds,
  mergeExerciseLibraries,
  serializeExerciseLibrarySignature,
} from './exerciseLibrarySync';

export const CUSTOM_LIBRARY_KEY = 'LB_CUSTOM_LIBRARY_EXERCISES';
export const DELETED_LIBRARY_KEY = 'LB_DELETED_LIBRARY_EXERCISES';
export const LIBRARY_DIRTY_KEY = 'LB_EXERCISE_LIBRARY_DIRTY';
export const LIBRARY_LAST_SYNC_KEY = 'LB_EXERCISE_LIBRARY_LAST_SYNC';

const BUILT_IN_IDS = new Set<string>(ENRICHED_LIBRARY.map((ex) => ex.id));

let inFlightSync: Promise<SyncExerciseLibraryResult> | null = null;

export interface SyncExerciseLibraryResult {
  ok: boolean;
  customCount: number;
  totalCount: number;
  pushedToServer: boolean;
  error?: string;
}

export function getActiveLibraryAuth(): { token: string | null; canWrite: boolean; isReadOnly: boolean } {
  try {
    const raw = localStorage.getItem('lb_user');
    if (!raw) return { token: null, canWrite: false, isReadOnly: false };
    const parsed = JSON.parse(raw);
    const token = typeof parsed?.token === 'string' && parsed.token ? parsed.token : null;
    const isReadOnly = Boolean(parsed?.supervision);
    const canWrite = Boolean(token && parsed?.role === 'coach' && !isReadOnly);
    return { token, canWrite, isReadOnly };
  } catch {
    return { token: null, canWrite: false, isReadOnly: false };
  }
}

export function readLocalExerciseLibrary(): {
  customExercises: EnrichedExercise[];
  deletedExerciseIds: string[];
} {
  let rawCustom: unknown = [];
  let rawDeleted: unknown = [];
  try {
    const sCustom = localStorage.getItem(CUSTOM_LIBRARY_KEY);
    if (sCustom) rawCustom = JSON.parse(sCustom);
  } catch {}
  try {
    const sDeleted = localStorage.getItem(DELETED_LIBRARY_KEY);
    if (sDeleted) rawDeleted = JSON.parse(sDeleted);
  } catch {}

  const deletedExerciseIds = dedupeDeletedIds(rawDeleted);
  const { customExercises } = dedupeCustomExercises<EnrichedExercise>(
    rawCustom,
    deletedExerciseIds,
    BUILT_IN_IDS
  );
  return { customExercises, deletedExerciseIds };
}

export function writeLocalExerciseLibrary(
  customExercises: EnrichedExercise[],
  deletedExerciseIds: string[],
  markDirty = false
): { customExercises: EnrichedExercise[]; deletedExerciseIds: string[] } {
  const cleanDeleted = dedupeDeletedIds(deletedExerciseIds);
  const { customExercises: cleanCustom } = dedupeCustomExercises<EnrichedExercise>(
    customExercises,
    cleanDeleted,
    BUILT_IN_IDS
  );
  try {
    localStorage.setItem(CUSTOM_LIBRARY_KEY, JSON.stringify(cleanCustom));
    localStorage.setItem(DELETED_LIBRARY_KEY, JSON.stringify(cleanDeleted));
    if (markDirty) {
      localStorage.setItem(LIBRARY_DIRTY_KEY, '1');
    }
  } catch (err) {
    console.warn('[ExerciseSync] Falha ao gravar biblioteca local:', err);
  }
  try {
    window.dispatchEvent(new Event('custom-library-synced'));
  } catch {}
  return { customExercises: cleanCustom, deletedExerciseIds: cleanDeleted };
}

function countTotalCombined(customExercises: EnrichedExercise[], deletedExerciseIds: string[]): number {
  const deletedSet = new Set(deletedExerciseIds);
  const customIds = new Set(customExercises.map((e) => e.id));
  let total = customExercises.filter((e) => !deletedSet.has(e.id)).length;
  for (const b of ENRICHED_LIBRARY) {
    if (!deletedSet.has(b.id) && !customIds.has(b.id)) {
      total++;
    }
  }
  return total;
}

export async function syncExerciseLibraryWithServer(options?: {
  token?: string | null;
  canWrite?: boolean;
}): Promise<SyncExerciseLibraryResult> {
  if (inFlightSync) return inFlightSync;

  const task = (async (): Promise<SyncExerciseLibraryResult> => {
    const fallbackAuth = getActiveLibraryAuth();
    const token = options?.token !== undefined ? options.token : fallbackAuth.token;
    const canWrite = options?.canWrite !== undefined ? options.canWrite : fallbackAuth.canWrite;

    const local = readLocalExerciseLibrary();
    if (!token) {
      return {
        ok: false,
        customCount: local.customExercises.length,
        totalCount: countTotalCombined(local.customExercises, local.deletedExerciseIds),
        pushedToServer: false,
        error: 'Usuário não autenticado.',
      };
    }

    try {
      const getRes = await fetchWithDeadline('/api/exercise-library', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'include',
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!getRes.ok) {
        const msg = await getRes.text().catch(() => '');
        return {
          ok: false,
          customCount: local.customExercises.length,
          totalCount: countTotalCombined(local.customExercises, local.deletedExerciseIds),
          pushedToServer: false,
          error: msg || `HTTP ${getRes.status}`,
        };
      }

      const remoteRaw = await getRes.json();
      const remoteDeleted = dedupeDeletedIds(remoteRaw?.deletedExerciseIds);
      const { customExercises: remoteCustom } = dedupeCustomExercises<EnrichedExercise>(
        remoteRaw?.customExercises,
        remoteDeleted,
        BUILT_IN_IDS
      );

      // Bidirectional merge: preserves tablet's unsynced exercises + server exercises without duplicates
      const merged = mergeExerciseLibraries<EnrichedExercise>(
        local,
        { customExercises: remoteCustom, deletedExerciseIds: remoteDeleted },
        BUILT_IN_IDS
      );

      const remoteSig = serializeExerciseLibrarySignature(remoteCustom, remoteDeleted);
      const mergedSig = serializeExerciseLibrarySignature(merged.customExercises, merged.deletedExerciseIds);
      const isDirty = (() => {
        try {
          return localStorage.getItem(LIBRARY_DIRTY_KEY) === '1';
        } catch {
          return false;
        }
      })();

      let finalState = merged;
      let pushedToServer = false;

      if (canWrite && (mergedSig !== remoteSig || isDirty)) {
        const putRes = await fetchWithDeadline('/api/exercise-library', {
          method: 'PUT',
          cache: 'no-store',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: 'merge',
            customExercises: merged.customExercises,
            deletedExerciseIds: merged.deletedExerciseIds,
          }),
        });

        if (putRes.ok) {
          const savedRaw = await putRes.json();
          const savedDeleted = dedupeDeletedIds(savedRaw?.deletedExerciseIds);
          const { customExercises: savedCustom } = dedupeCustomExercises<EnrichedExercise>(
            savedRaw?.customExercises,
            savedDeleted,
            BUILT_IN_IDS
          );
          finalState = { customExercises: savedCustom, deletedExerciseIds: savedDeleted };
          pushedToServer = true;
          try {
            localStorage.removeItem(LIBRARY_DIRTY_KEY);
          } catch {}
        } else {
          const errText = await putRes.text().catch(() => '');
          writeLocalExerciseLibrary(merged.customExercises, merged.deletedExerciseIds, true);
          return {
            ok: false,
            customCount: merged.customExercises.length,
            totalCount: countTotalCombined(merged.customExercises, merged.deletedExerciseIds),
            pushedToServer: false,
            error: errText || `HTTP ${putRes.status}`,
          };
        }
      } else {
        try {
          localStorage.removeItem(LIBRARY_DIRTY_KEY);
        } catch {}
      }

      writeLocalExerciseLibrary(finalState.customExercises, finalState.deletedExerciseIds, false);
      try {
        localStorage.setItem(LIBRARY_LAST_SYNC_KEY, new Date().toISOString());
      } catch {}

      return {
        ok: true,
        customCount: finalState.customExercises.length,
        totalCount: countTotalCombined(finalState.customExercises, finalState.deletedExerciseIds),
        pushedToServer,
      };
    } catch (err: any) {
      return {
        ok: false,
        customCount: local.customExercises.length,
        totalCount: countTotalCombined(local.customExercises, local.deletedExerciseIds),
        pushedToServer: false,
        error: err?.message || 'Erro de conexão',
      };
    }
  })();

  inFlightSync = task.finally(() => {
    inFlightSync = null;
  });
  return inFlightSync;
}

export async function persistAndSyncExerciseLibrary(params: {
  customExercises: EnrichedExercise[];
  deletedExerciseIds: string[];
  removeIds?: string[];
  restoreIds?: string[];
}): Promise<SyncExerciseLibraryResult> {
  const { token, canWrite } = getActiveLibraryAuth();
  const savedLocal = writeLocalExerciseLibrary(params.customExercises, params.deletedExerciseIds, true);

  if (!token || !canWrite) {
    return {
      ok: false,
      customCount: savedLocal.customExercises.length,
      totalCount: countTotalCombined(savedLocal.customExercises, savedLocal.deletedExerciseIds),
      pushedToServer: false,
      error: !token ? 'Sem sessão ativa' : 'Modo somente leitura',
    };
  }

  try {
    const res = await fetchWithDeadline('/api/exercise-library', {
      method: 'PUT',
      cache: 'no-store',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        mode: 'merge',
        customExercises: savedLocal.customExercises,
        deletedExerciseIds: savedLocal.deletedExerciseIds,
        ...(params.removeIds?.length ? { removeIds: params.removeIds } : {}),
        ...(params.restoreIds?.length ? { restoreIds: params.restoreIds } : {}),
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        customCount: savedLocal.customExercises.length,
        totalCount: countTotalCombined(savedLocal.customExercises, savedLocal.deletedExerciseIds),
        pushedToServer: false,
        error: errText || `HTTP ${res.status}`,
      };
    }

    const serverRaw = await res.json();
    const serverDeleted = dedupeDeletedIds(serverRaw?.deletedExerciseIds);
    const { customExercises: serverCustom } = dedupeCustomExercises<EnrichedExercise>(
      serverRaw?.customExercises,
      serverDeleted,
      BUILT_IN_IDS
    );

    writeLocalExerciseLibrary(serverCustom, serverDeleted, false);
    try {
      localStorage.setItem(LIBRARY_LAST_SYNC_KEY, new Date().toISOString());
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('lb_sports_data_sync');
        bc.postMessage('exercise_library_updated');
        bc.close();
      }
    } catch {}

    return {
      ok: true,
      customCount: serverCustom.length,
      totalCount: countTotalCombined(serverCustom, serverDeleted),
      pushedToServer: true,
    };
  } catch (err: any) {
    return {
      ok: false,
      customCount: savedLocal.customExercises.length,
      totalCount: countTotalCombined(savedLocal.customExercises, savedLocal.deletedExerciseIds),
      pushedToServer: false,
      error: err?.message || 'Erro de conexão',
    };
  }
}
