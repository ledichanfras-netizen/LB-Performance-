import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PGlite } from '@electric-sql/pglite';
import {
  SORENESS_BODY_REGIONS,
  formatSorenessRegionLabel,
  formatSorenessSummary,
  normalizeSorenessRegions,
  normalizeSorenessType,
} from '../src/utils/wellnessSoreness';
import { readinessForDisplay } from '../src/utils/readinessDisplay';
import { validateSportsPayload } from './sportsValidation';
import { saveStudentData } from './studentSave';
import { generateAthleteDecisionMatrix } from '../src/utils/decisionMatrixEngine';
import { buildFullAthleteChatContext } from '../src/utils/aiAthleteContext';
import AthleteDashboardPanel from '../src/components/AthleteDashboardPanel';
import type { Athlete } from '../src/types';

test('soreness region labels, normalization, and summaries handle lateral and trunk regions cleanly', () => {
  const hamstrings = SORENESS_BODY_REGIONS.find((r) => r.id === 'hamstrings')!;
  const lumbar = SORENESS_BODY_REGIONS.find((r) => r.id === 'lumbar')!;

  assert.equal(formatSorenessRegionLabel(hamstrings, 'Direito'), 'Isquiotibiais (Coxa Post.) (Dir.)');
  assert.equal(formatSorenessRegionLabel(hamstrings, 'Bilateral'), 'Isquiotibiais (Coxa Post.) (Bilat.)');
  assert.equal(formatSorenessRegionLabel(lumbar, 'Esquerdo'), 'Coluna / Lombar');

  assert.equal(normalizeSorenessType('doms'), 'doms');
  assert.equal(normalizeSorenessType('symptom'), 'symptom');
  assert.equal(normalizeSorenessType('other'), undefined);

  assert.deepEqual(
    normalizeSorenessRegions([' Joelho (Dir.) ', 'Joelho (Dir.)', '', 'Coluna / Lombar']),
    ['Joelho (Dir.)', 'Coluna / Lombar'],
  );

  assert.equal(
    formatSorenessSummary({
      soreness: 5,
      sorenessType: 'symptom',
      sorenessRegions: ['Joelho (Dir.)', 'Panturrilha (Dir.)'],
      sorenessNotes: 'Pontada ao desacelerar',
    }),
    'Dor Sintoma • Joelho (Dir.), Panturrilha (Dir.) • Obs: Pontada ao desacelerar',
  );

  assert.equal(
    formatSorenessSummary({
      soreness: 0,
      sorenessType: 'symptom',
      sorenessRegions: ['Joelho (Dir.)'],
    }),
    null,
  );
});

test('readinessForDisplay normalizes snake_case soreness fields from database snapshots', () => {
  const row: any = {
    id: 'w1',
    date: '2026-12-01',
    fatigue: '4',
    stress: '3',
    soreness: '6',
    mood: '7',
    sleep: '7.5',
    soreness_type: 'doms',
    soreness_regions: JSON.stringify(['Quadríceps (Coxa Ant.) (Bilat.)', 'Glúteo / Quadril (Bilat.)']),
    soreness_notes: 'Peso pós-treino de força',
  };

  const normalized = readinessForDisplay(row);
  assert.equal(normalized.soreness, 6);
  assert.equal(normalized.sorenessType, 'doms');
  assert.deepEqual(normalized.sorenessRegions, [
    'Quadríceps (Coxa Ant.) (Bilat.)',
    'Glúteo / Quadril (Bilat.)',
  ]);
  assert.equal(normalized.sorenessNotes, 'Peso pós-treino de força');
});

test('validateSportsPayload accepts valid soreness details and rejects invalid pain type or regions', () => {
  assert.doesNotThrow(() =>
    validateSportsPayload([
      {
        id: 'ath-1',
        wellness: [
          {
            id: 'w1',
            date: '2026-12-01',
            soreness: 4,
            sorenessType: 'symptom',
            sorenessRegions: ['Isquiotibiais (Coxa Post.) (Esq.)'],
            sorenessNotes: 'Desconforto no tendão proximal',
          },
        ],
      },
    ]),
  );

  assert.throws(
    () =>
      validateSportsPayload([
        {
          id: 'ath-1',
          wellness: [{ id: 'w1', date: '2026-12-01', soreness: 4, sorenessType: 'lesao' }],
        },
      ]),
    /tipo de dor/,
  );

  assert.throws(
    () =>
      validateSportsPayload([
        {
          id: 'ath-1',
          wellness: [{ id: 'w1', date: '2026-12-01', soreness: 4, sorenessRegions: [''] }],
        },
      ]),
    /regiões de dor/,
  );
});

test('saveStudentData persists sorenessType/sorenessRegions/sorenessNotes and clears them when soreness resets to 0', async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE SCHEMA lb_accounts;
      CREATE TABLE lb_accounts.athlete_scopes(athlete_id text, organization_id text);
      CREATE TABLE lb_accounts.athlete_archives(athlete_id text);
      CREATE TABLE athletes(id text PRIMARY KEY, injury_history text, updated_at timestamptz DEFAULT now());
      INSERT INTO athletes(id) VALUES('a');
      INSERT INTO lb_accounts.athlete_scopes VALUES('a', 'org');
      CREATE TABLE wellness(
        id text PRIMARY KEY,
        athlete_id text,
        date text,
        readiness_score numeric,
        fatigue integer,
        sleep real,
        stress integer,
        soreness integer,
        soreness_type text,
        soreness_regions jsonb,
        soreness_notes text,
        mood integer
      );
      CREATE TABLE external_sessions(id text PRIMARY KEY, athlete_id text, date text);
      CREATE TABLE workouts(id text PRIMARY KEY, athlete_id text, status text, rpe real, duration_minutes real, archived_at timestamptz);`);

    const pool: any = {
      connect: async () => ({
        query: (sql: string, args: any[]) => db.query(sql, args),
        release: () => {},
      }),
    };
    const account: any = { user_id: 'u1', role: 'athlete', athlete_id: 'a', organization_id: 'org' };
    const revision = async () => (await db.query("SELECT updated_at FROM athletes WHERE id='a'")).rows[0].updated_at;

    await saveStudentData(pool, account, [
      {
        id: 'a',
        syncRevision: await revision(),
        wellness: [
          {
            id: 'w1',
            date: '2026-12-01',
            readinessScore: 72,
            fatigue: 3,
            sleep: 7.5,
            stress: 2,
            soreness: 4,
            sorenessType: 'symptom',
            sorenessRegions: ['Joelho (Dir.)'],
            sorenessNotes: 'Estalo ao agachar',
            mood: 7,
          },
        ],
      },
    ]);

    let saved = (await db.query("SELECT soreness, soreness_type, soreness_regions, soreness_notes FROM wellness WHERE id='w1'")).rows[0];
    assert.equal(saved.soreness, 4);
    assert.equal(saved.soreness_type, 'symptom');
    assert.deepEqual(saved.soreness_regions, ['Joelho (Dir.)']);
    assert.equal(saved.soreness_notes, 'Estalo ao agachar');

    await saveStudentData(pool, account, [
      {
        id: 'a',
        syncRevision: await revision(),
        wellness: [
          {
            id: 'w1',
            date: '2026-12-01',
            readinessScore: 95,
            fatigue: 1,
            sleep: 8,
            stress: 1,
            soreness: 0,
            sorenessType: undefined,
            sorenessRegions: [],
            sorenessNotes: undefined,
            mood: 9,
          },
        ],
      },
    ]);

    saved = (await db.query("SELECT soreness, soreness_type, soreness_regions, soreness_notes FROM wellness WHERE id='w1'")).rows[0];
    assert.equal(saved.soreness, 0);
    assert.equal(saved.soreness_type, null);
    assert.deepEqual(saved.soreness_regions, []);
    assert.equal(saved.soreness_notes, null);
  } finally {
    await db.close();
  }
});

test('Decision Matrix, AI Chat context, and AthleteDashboardPanel surface DOMS/symptom pain classification and body parts', () => {
  const athlete: Athlete = {
    id: 'ath-pain',
    name: 'Lucas Silva',
    dob: '2001-03-14',
    gender: 'M',
    weight: 76,
    height: 180,
    modality: 'Futebol',
    competitiveLevel: 'profissional',
    assessments: {},
    wellness: [
      {
        id: 'w-today',
        date: '2026-12-01',
        fatigue: 3,
        sleep: 7.5,
        sleepQuality: 7,
        stress: 2,
        soreness: 3,
        sorenessType: 'symptom',
        sorenessRegions: ['Isquiotibiais (Coxa Post.) (Esq.)', 'Coluna / Lombar'],
        sorenessNotes: 'Fisgada leve ao sprintar',
        mood: 7,
        cognitiveLoad: 2,
        readinessScore: 76,
      },
    ],
    workouts: [],
    externalSessions: [],
  };

  const matrix = generateAthleteDecisionMatrix(athlete);
  const symptomSignal = matrix.attentionSignals.find((s) => s.id === 'att-dor-sintoma');
  assert.ok(symptomSignal, 'Expected att-dor-sintoma attention signal for symptom pain');
  assert.match(symptomSignal!.title, /Dor Sintoma/);
  assert.match(symptomSignal!.description, /Isquiotibiais \(Coxa Post\.\) \(Esq\.\)/);

  const aiContext = buildFullAthleteChatContext(athlete, '2026-12-01');
  assert.match(aiContext, /Dor Sintoma/);
  assert.match(aiContext, /Isquiotibiais \(Coxa Post\.\) \(Esq\.\)/);
  assert.match(aiContext, /Coluna \/ Lombar/);

  const html = renderToStaticMarkup(
    React.createElement(AthleteDashboardPanel, {
      athlete,
      role: 'coach',
      today: '2026-12-01',
      lbx: null,
      onStartWorkout: () => {},
      onOpenReadiness: () => {},
      onOpenLoad: () => {},
    }),
  );
  assert.match(html, /Dor Sintoma/);
  assert.match(html, /Isquiotibiais \(Coxa Post\.\) \(Esq\.\)/);
});
