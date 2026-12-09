import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import {
  buildCombinedExerciseLibrary,
  dedupeCustomExercises,
  mergeExerciseLibraries,
  normalizeExerciseName,
  sanitizeMediaUrl,
} from '../src/utils/exerciseLibrarySync';
import {
  getOrganizationExerciseLibrary,
  saveOrganizationExerciseLibrary,
} from './exerciseLibrary';

async function createTestDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS lb_accounts;
    CREATE TABLE IF NOT EXISTS public.athletes (
      id TEXT PRIMARY KEY,
      name TEXT,
      injury_history TEXT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS lb_accounts.athlete_scopes (
      athlete_id TEXT PRIMARY KEY REFERENCES public.athletes(id),
      organization_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS public.organization_exercise_libraries (
      organization_id TEXT PRIMARY KEY,
      custom_exercises JSONB NOT NULL DEFAULT '[]'::jsonb,
      deleted_exercise_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_by TEXT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);
  return {
    query: (sql: string, params?: any[]) => db.query(sql, params),
    connect: async () => ({
      query: (sql: string, params?: any[]) => db.query(sql, params),
      release: () => undefined,
    }),
  } as any;
}

test('deduplication collapses identical IDs and normalized names across devices without losing videoUrl', () => {
  const tabletExercise = {
    id: 'custom-lib-tablet-1',
    name: 'Saída de Afundo Reativo',
    category: 'Potência',
    muscleGroup: 'MMII',
    videoUrl: 'https://youtu.be/example123',
    updatedAt: '2026-12-09T10:00:00.000Z',
  };
  const phoneDuplicate = {
    id: 'custom-lib-phone-9',
    name: '  saida   de afundo reativo ',
    category: 'MMII',
    muscleGroup: 'MMII',
    updatedAt: '2026-12-09T09:00:00.000Z',
  };

  const { customExercises } = dedupeCustomExercises([phoneDuplicate, tabletExercise]);
  assert.equal(customExercises.length, 1);
  assert.equal(customExercises[0].name, 'Saída de Afundo Reativo');
  assert.equal(customExercises[0].videoUrl, 'https://youtu.be/example123');
  assert.equal(normalizeExerciseName(customExercises[0].name), 'saida de afundo reativo');
});

test('bidirectional merge preserves Tablet unsynced exercises (180 vs 163) and removes duplicates', () => {
  const builtIns = [
    { id: 'mmii-1', name: 'Agachamento Livre' },
    { id: 'mmss-1', name: 'Supino Reto' },
  ];

  const tabletLocal = {
    customExercises: [
      { id: 'custom-1', name: 'Saída de Afundo Reativo', category: 'Potência', updatedAt: '2026-12-09T10:00:00.000Z' },
      { id: 'custom-2', name: 'Salto Lateral Unilateral', category: 'Potência', updatedAt: '2026-12-09T10:01:00.000Z' },
    ],
    deletedExerciseIds: [],
  };

  const phoneServer = {
    customExercises: [
      { id: 'custom-phone-dup', name: 'Saida de Afundo Reativo', category: 'MMII', updatedAt: '2026-12-08T10:00:00.000Z' },
      { id: 'custom-3', name: 'Prancha Dinâmica', category: 'Core', updatedAt: '2026-12-08T10:00:00.000Z' },
    ],
    deletedExerciseIds: [],
  };

  const merged = mergeExerciseLibraries(tabletLocal, phoneServer, new Set(['mmii-1', 'mmss-1']));
  assert.equal(merged.customExercises.length, 3);
  const combined = buildCombinedExerciseLibrary(builtIns, merged.customExercises, merged.deletedExerciseIds);
  assert.equal(combined.length, 5);
  assert.equal(combined.filter((x) => normalizeExerciseName(x.name) === 'saida de afundo reativo').length, 1);
});

test('organization exercise library saves, merges, isolates orgs, and deletes cleanly in PostgreSQL', async () => {
  const pool = await createTestDb();

  // Tablet pushes Saída de Afundo Reativo for Org A
  const savedA1 = await saveOrganizationExerciseLibrary(pool, 'org-a', 'coach-1', {
    mode: 'merge',
    customExercises: [
      {
        id: 'custom-tablet-afundo',
        name: 'Saída de Afundo Reativo',
        category: 'Potência',
        muscleGroup: 'MMII',
        videoUrl: 'https://www.youtube.com/watch?v=abc',
        updatedAt: '2026-12-09T10:00:00.000Z',
      },
    ],
    deletedExerciseIds: [],
  });

  assert.equal(savedA1.customExercises.length, 1);
  assert.equal(savedA1.customExercises[0].name, 'Saída de Afundo Reativo');

  // Phone loads Org A and sees Saída de Afundo Reativo
  const loadedA = await getOrganizationExerciseLibrary(pool, 'org-a');
  assert.equal(loadedA.customExercises.length, 1);
  assert.equal(loadedA.customExercises[0].name, 'Saída de Afundo Reativo');

  // Org B is strictly isolated
  const loadedB = await getOrganizationExerciseLibrary(pool, 'org-b');
  assert.equal(loadedB.customExercises.length, 0);

  // Phone pushes another exercise while missing Tablet's exercise -> merge keeps BOTH!
  const savedA2 = await saveOrganizationExerciseLibrary(pool, 'org-a', 'coach-1', {
    mode: 'merge',
    customExercises: [
      {
        id: 'custom-pc-new',
        name: 'Corrida com Trenó',
        category: 'Velocidade',
        muscleGroup: 'MMII',
        updatedAt: '2026-12-09T10:05:00.000Z',
      },
    ],
    deletedExerciseIds: [],
  });
  assert.equal(savedA2.customExercises.length, 2);

  // Explicit deletion removes only target ID
  const afterDelete = await saveOrganizationExerciseLibrary(pool, 'org-a', 'coach-1', {
    mode: 'merge',
    customExercises: savedA2.customExercises.filter((x) => x.id !== 'custom-pc-new'),
    deletedExerciseIds: ['custom-pc-new'],
    removeIds: ['custom-pc-new'],
  });
  assert.equal(afterDelete.customExercises.length, 1);
  assert.equal(afterDelete.customExercises[0].id, 'custom-tablet-afundo');
  assert.ok(afterDelete.deletedExerciseIds.includes('custom-pc-new'));
});

test('legacy meta-custom-library-exercises row migrates only for owning organization', async () => {
  const pool = await createTestDb();
  await pool.query(
    `INSERT INTO public.athletes (id, name, injury_history) VALUES ($1, $2, $3)`,
    [
      'meta-custom-library-exercises',
      'Meta',
      JSON.stringify({
        customLibraryExercises: [{ id: 'legacy-1', name: 'Saída de Afundo Reativo', category: 'MMII' }],
        deletedExerciseIds: ['mmii-99'],
      }),
    ]
  );
  await pool.query(
    `INSERT INTO lb_accounts.athlete_scopes (athlete_id, organization_id) VALUES ($1, $2)`,
    ['meta-custom-library-exercises', 'org-owner']
  );

  const ownerLib = await getOrganizationExerciseLibrary(pool, 'org-owner');
  assert.equal(ownerLib.customExercises.length, 1);
  assert.equal(ownerLib.customExercises[0].name, 'Saída de Afundo Reativo');
  assert.deepEqual(ownerLib.deletedExerciseIds, ['mmii-99']);

  const otherLib = await getOrganizationExerciseLibrary(pool, 'org-other');
  assert.equal(otherLib.customExercises.length, 0);
});

test('sanitizeMediaUrl blocks javascript/html data URLs and keeps https URLs', () => {
  assert.equal(sanitizeMediaUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeMediaUrl('data:text/html,<script>1</script>'), undefined);
  assert.equal(sanitizeMediaUrl('https://youtube.com/watch?v=123'), 'https://youtube.com/watch?v=123');
});
