import { Router, RequestHandler } from 'express';
import type { Pool, PoolClient } from 'pg';
import {
  dedupeCustomExercises,
  dedupeDeletedIds,
  mergeExerciseLibraries,
  SyncableExercise,
} from '../src/utils/exerciseLibrarySync';
import { ENRICHED_LIBRARY } from '../src/data/exercises';
import { ScopeDenied } from './scope';

const BUILT_IN_IDS = new Set<string>(ENRICHED_LIBRARY.map((ex) => ex.id));

const EXERCISE_LIBRARY_DDL = `
CREATE TABLE IF NOT EXISTS public.organization_exercise_libraries (
  organization_id TEXT PRIMARY KEY,
  custom_exercises JSONB NOT NULL DEFAULT '[]'::jsonb,
  deleted_exercise_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by TEXT,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
)`;

let exerciseLibSchemaReady = false;
let exerciseLibSchemaPromise: Promise<void> | null = null;

export async function ensureExerciseLibrarySchema(
  poolOrClient: { query: (sql: string, params?: any[]) => Promise<any> }
): Promise<void> {
  if (exerciseLibSchemaReady) return;
  if (!exerciseLibSchemaPromise) {
    exerciseLibSchemaPromise = (async () => {
      try {
        await poolOrClient.query(EXERCISE_LIBRARY_DDL);
      } catch (err: any) {
        // In environments without CREATE TABLE permission (e.g., restricted app role),
        // Drizzle schema push creates the table ahead of time.
        if (err?.code !== '42501') {
          console.warn('[ExerciseLibrary] ensureSchema:', err?.code || '', err?.message || err);
        }
      }
      exerciseLibSchemaReady = true;
    })().catch((err) => {
      exerciseLibSchemaPromise = null;
      throw err;
    });
  }
  return exerciseLibSchemaPromise;
}

function parseJsonArray(val: unknown): any[] {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function readLegacyScopedLibrary(
  client: Pick<PoolClient, 'query'>,
  organizationId: string
): Promise<{ customExercises: SyncableExercise[]; deletedExerciseIds: string[] } | null> {
  try {
    const res = await client.query(
      `SELECT a.injury_history
       FROM public.athletes a
       JOIN lb_accounts.athlete_scopes s ON s.athlete_id = a.id
       WHERE a.id = 'meta-custom-library-exercises'
         AND s.organization_id = $1`,
      [organizationId]
    );
    const raw = res.rows[0]?.injury_history;
    if (!raw || typeof raw !== 'string') return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const deletedExerciseIds = dedupeDeletedIds(parsed.deletedExerciseIds);
    const { customExercises } = dedupeCustomExercises(
      parsed.customLibraryExercises,
      deletedExerciseIds,
      BUILT_IN_IDS
    );
    return { customExercises, deletedExerciseIds };
  } catch {
    return null;
  }
}

export async function getOrganizationExerciseLibrary(
  pool: Pick<Pool, 'query' | 'connect'>,
  organizationId: string
): Promise<{ customExercises: SyncableExercise[]; deletedExerciseIds: string[]; updatedAt: string | null }> {
  if (!organizationId || typeof organizationId !== 'string') {
    throw new ScopeDenied('Organização inválida.');
  }
  await ensureExerciseLibrarySchema(pool);

  const res = await pool.query(
    `SELECT custom_exercises, deleted_exercise_ids, updated_at
     FROM public.organization_exercise_libraries
     WHERE organization_id = $1`,
    [organizationId]
  );

  if (res.rows.length > 0) {
    const row = res.rows[0];
    const deletedExerciseIds = dedupeDeletedIds(parseJsonArray(row.deleted_exercise_ids));
    const { customExercises } = dedupeCustomExercises(
      parseJsonArray(row.custom_exercises),
      deletedExerciseIds,
      BUILT_IN_IDS
    );
    return {
      customExercises,
      deletedExerciseIds,
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    };
  }

  const legacy = await readLegacyScopedLibrary(pool, organizationId);
  if (legacy && (legacy.customExercises.length > 0 || legacy.deletedExerciseIds.length > 0)) {
    const inserted = await pool.query(
      `INSERT INTO public.organization_exercise_libraries (organization_id, custom_exercises, deleted_exercise_ids, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3::jsonb, 'legacy-migration', CURRENT_TIMESTAMP)
       ON CONFLICT (organization_id) DO NOTHING
       RETURNING updated_at`,
      [
        organizationId,
        JSON.stringify(legacy.customExercises),
        JSON.stringify(legacy.deletedExerciseIds),
      ]
    );
    return {
      ...legacy,
      updatedAt: inserted.rows[0]?.updated_at ? new Date(inserted.rows[0].updated_at).toISOString() : new Date().toISOString(),
    };
  }

  return {
    customExercises: [],
    deletedExerciseIds: [],
    updatedAt: null,
  };
}

export interface SaveExerciseLibraryInput {
  customExercises?: unknown;
  deletedExerciseIds?: unknown;
  removeIds?: unknown;
  restoreIds?: unknown;
  mode?: 'merge' | 'replace';
}

export class ExerciseLibraryValidationError extends Error {}

export async function saveOrganizationExerciseLibrary(
  pool: Pick<Pool, 'query' | 'connect'>,
  organizationId: string,
  userId: string,
  input: SaveExerciseLibraryInput
): Promise<{ customExercises: SyncableExercise[]; deletedExerciseIds: string[]; updatedAt: string }> {
  if (!organizationId || typeof organizationId !== 'string') {
    throw new ScopeDenied('Organização inválida.');
  }
  await ensureExerciseLibrarySchema(pool);

  const mode = input?.mode === 'replace' ? 'replace' : 'merge';
  const rawCustom = input?.customExercises ?? [];
  const rawDeleted = input?.deletedExerciseIds ?? [];
  if (!Array.isArray(rawCustom) || rawCustom.length > 2000) {
    throw new ExerciseLibraryValidationError('Lista de exercícios customizados inválida ou excede o limite (2000).');
  }
  if (!Array.isArray(rawDeleted) || rawDeleted.length > 2000) {
    throw new ExerciseLibraryValidationError('Lista de exercícios removidos inválida ou excede o limite (2000).');
  }

  const removeIds = dedupeDeletedIds(input?.removeIds ?? []);
  const restoreIds = new Set(dedupeDeletedIds(input?.restoreIds ?? []));
  const incomingDeleted = dedupeDeletedIds(rawDeleted);
  const { customExercises: incomingCustom } = dedupeCustomExercises(rawCustom, [], BUILT_IN_IDS);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existingRes = await client.query(
      `SELECT custom_exercises, deleted_exercise_ids
       FROM public.organization_exercise_libraries
       WHERE organization_id = $1
       FOR UPDATE`,
      [organizationId]
    );

    let existingCustom: SyncableExercise[] = [];
    let existingDeleted: string[] = [];

    if (existingRes.rows.length > 0) {
      existingDeleted = dedupeDeletedIds(parseJsonArray(existingRes.rows[0].deleted_exercise_ids));
      existingCustom = dedupeCustomExercises(
        parseJsonArray(existingRes.rows[0].custom_exercises),
        existingDeleted,
        BUILT_IN_IDS
      ).customExercises;
    } else {
      const legacy = await readLegacyScopedLibrary(client, organizationId);
      if (legacy) {
        existingCustom = legacy.customExercises;
        existingDeleted = legacy.deletedExerciseIds;
      }
    }

    // Apply explicit restores (remove from deleted lists so edited/re-created items survive)
    if (restoreIds.size > 0) {
      existingDeleted = existingDeleted.filter((id) => !restoreIds.has(id));
    }

    const filteredIncomingDeleted = incomingDeleted.filter((id) => !restoreIds.has(id));
    const filteredIncomingCustom = incomingCustom.filter((ex) => !removeIds.includes(ex.id));

    let nextState: { customExercises: SyncableExercise[]; deletedExerciseIds: string[] };
    if (mode === 'replace') {
      const deletedSet = new Set([...filteredIncomingDeleted, ...removeIds]);
      const { customExercises } = dedupeCustomExercises(
        filteredIncomingCustom,
        deletedSet,
        BUILT_IN_IDS
      );
      nextState = {
        customExercises,
        deletedExerciseIds: Array.from(deletedSet),
      };
    } else {
      const filteredExistingCustom = existingCustom.filter((ex) => !removeIds.includes(ex.id));
      nextState = mergeExerciseLibraries(
        {
          customExercises: filteredIncomingCustom,
          deletedExerciseIds: [...filteredIncomingDeleted, ...removeIds],
        },
        {
          customExercises: filteredExistingCustom,
          deletedExerciseIds: [...existingDeleted, ...removeIds],
        },
        BUILT_IN_IDS
      );
    }

    if (nextState.customExercises.length > 2000 || nextState.deletedExerciseIds.length > 2000) {
      throw new ExerciseLibraryValidationError('Biblioteca excede o limite de 2000 registros.');
    }

    const savedRes = await client.query(
      `INSERT INTO public.organization_exercise_libraries
         (organization_id, custom_exercises, deleted_exercise_ids, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3::jsonb, $4, CURRENT_TIMESTAMP)
       ON CONFLICT (organization_id) DO UPDATE
         SET custom_exercises = EXCLUDED.custom_exercises,
             deleted_exercise_ids = EXCLUDED.deleted_exercise_ids,
             updated_by = EXCLUDED.updated_by,
             updated_at = CURRENT_TIMESTAMP
       RETURNING updated_at`,
      [
        organizationId,
        JSON.stringify(nextState.customExercises),
        JSON.stringify(nextState.deletedExerciseIds),
        userId || null,
      ]
    );

    await client.query('COMMIT');
    return {
      customExercises: nextState.customExercises,
      deletedExerciseIds: nextState.deletedExerciseIds,
      updatedAt: savedRes.rows[0]?.updated_at
        ? new Date(savedRes.rows[0].updated_at).toISOString()
        : new Date().toISOString(),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export function exerciseLibraryRouter(pool: Pool, authMiddleware: RequestHandler) {
  const router = Router();
  router.use(authMiddleware);
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  router.get('/', async (req: any, res) => {
    const account = req.account;
    if (!account?.organization_id || !['coach', 'athlete'].includes(account.role)) {
      return res.status(403).json({ error: 'Acesso não autorizado à biblioteca.' });
    }
    try {
      const library = await getOrganizationExerciseLibrary(pool, account.organization_id);
      return res.json(library);
    } catch (err: any) {
      if (err instanceof ScopeDenied) {
        return res.status(403).json({ error: err.message });
      }
      console.error('[ExerciseLibrary] GET:', err?.code || '', err?.message || err);
      return res.status(503).json({ error: 'Não foi possível carregar a biblioteca de exercícios.' });
    }
  });

  const handleSave = async (req: any, res: any) => {
    const account = req.account;
    if (!account?.organization_id || account.role !== 'coach' || req.user?.supervision) {
      return res.status(403).json({ error: 'Apenas o treinador titular pode atualizar a biblioteca.' });
    }
    try {
      const saved = await saveOrganizationExerciseLibrary(
        pool,
        account.organization_id,
        account.user_id,
        req.body || {}
      );
      return res.json(saved);
    } catch (err: any) {
      if (err instanceof ScopeDenied) {
        return res.status(403).json({ error: err.message });
      }
      if (err instanceof ExerciseLibraryValidationError) {
        return res.status(400).json({ error: err.message });
      }
      console.error('[ExerciseLibrary] SAVE:', err?.code || '', err?.message || err);
      return res.status(503).json({ error: 'Não foi possível salvar a biblioteca de exercícios.' });
    }
  };

  router.put('/', handleSave);
  router.post('/', handleSave);

  return router;
}
