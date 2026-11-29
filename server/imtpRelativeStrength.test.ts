import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import MetricEvolution from '../src/components/MetricEvolution';
import {
  imtpEvolutionTimeline,
  latestAndPreviousMetric,
  normalizeImtpForceKgf,
  normalizeImtpRelativeForce,
  resolveBodyMassForImtp,
  resolveImtpEntryMetrics,
} from '../src/utils/imtpRelativeStrength';
import type { Athlete } from '../src/types';

test('normalizes IMTP peak force (kgf or legacy N) and relative force (kgf/kg or N/kg)', () => {
  assert.equal(normalizeImtpForceKgf(0), null);
  assert.equal(normalizeImtpForceKgf(null), null);
  assert.equal(normalizeImtpForceKgf(220), 220);
  assert.equal(Number(normalizeImtpForceKgf(1961.33)!.toFixed(1)), 200);

  assert.equal(normalizeImtpRelativeForce(0), null);
  assert.equal(normalizeImtpRelativeForce(2.85), 2.85);
  assert.equal(Number(normalizeImtpRelativeForce(29.41995)!.toFixed(2)), 3);
});

test('resolves body mass from IMTP first, then nearest assessment weight, then athlete profile, without fabricating weight', () => {
  const assessments = {
    bioimpedance: [
      { id: 'b1', date: '2026-10-01', weight: 74 },
      { id: 'b2', date: '2026-11-10', weight: 76 },
    ],
    cmj: [{ id: 'c1', date: '2026-10-15', height: 42, power: 3000, depth: 30, flightTime: 580, weight: 75 }],
    imtp: [],
  } as unknown as Athlete['assessments'];

  assert.deepEqual(resolveBodyMassForImtp('2026-10-20', 77, assessments, 80), {
    weightKg: 77,
    source: 'imtp',
  });

  // Closest prior assessment on 2026-10-20 is CMJ on 2026-10-15 (75 kg) rather than future bioimpedance on 2026-11-10
  assert.deepEqual(resolveBodyMassForImtp('2026-10-20', null, assessments, 80), {
    weightKg: 75,
    source: 'cmj',
  });

  // Profile weight fallback when assessments have no weight
  assert.deepEqual(resolveBodyMassForImtp('2026-10-20', null, {} as Athlete['assessments'], 72.5), {
    weightKg: 72.5,
    source: 'profile',
  });

  // Never invents a fake weight like 80 or 82.5 when none exists
  assert.equal(resolveBodyMassForImtp('2026-10-20', 0, {} as Athlete['assessments'], null), null);
});

test('calculates relative strength from IMTP peak force and resolved body mass when relativePeakForce is missing', () => {
  const assessments = {
    bioimpedance: [{ id: 'b1', date: '2026-11-18', weight: 75 }],
    imtp: [
      { id: 'i1', date: '2026-11-19', peakForce: 240 },
      { id: 'i2', date: '2026-11-19', peakForce: 225 },
    ],
  } as unknown as Athlete['assessments'];

  const timeline = imtpEvolutionTimeline(assessments, 80);
  assert.equal(timeline.length, 1);
  assert.equal(timeline[0].peakForceKgf, 240);
  assert.equal(timeline[0].relativeForce, 3.2);
  assert.equal(timeline[0].weightKg, 75);
  assert.equal(timeline[0].weightSource, 'bioimpedance');
  assert.equal(timeline[0].count, 2);

  // Zero / absent peak force never creates fake positive result
  const emptyResolved = resolveImtpEntryMetrics(
    { id: 'i0', date: '2026-11-19', peakForce: 0 } as any,
    {} as Athlete['assessments'],
    null,
  );
  assert.equal(emptyResolved.peakForceKgf, null);
  assert.equal(emptyResolved.relativeForce, null);
});

test('computes latest and previous values independently for absolute and relative IMTP force', () => {
  const assessments = {
    imtp: [
      { id: 'i1', date: '2026-10-01', peakForce: 200, weight: 80, relativePeakForce: 2.5 },
      { id: 'i2', date: '2026-11-01', peakForce: 228, weight: 76 },
    ],
  } as unknown as Athlete['assessments'];

  const points = imtpEvolutionTimeline(assessments);
  const peak = latestAndPreviousMetric(points, (p) => p.peakForceKgf);
  const rel = latestAndPreviousMetric(points, (p) => p.relativeForce);

  assert.equal(peak.latest?.value, 228);
  assert.equal(peak.previous?.value, 200);
  assert.equal(rel.latest?.value, 3);
  assert.equal(rel.previous?.value, 2.5);
});

test('MetricEvolution renders both IMTP maximum force and relative strength in Painel Geral compact mode', () => {
  const assessments = {
    bioimpedance: [{ id: 'b1', date: '2026-11-10', weight: 70 }],
    imtp: [
      { id: 'i1', date: '2026-10-10', peakForce: 196, weight: 70, relativePeakForce: 2.8 },
      { id: 'i2', date: '2026-11-15', peakForce: 210 },
    ],
    cmj: [{ id: 'c1', date: '2026-11-15', height: 44, power: 3200, depth: 30, flightTime: 600 }],
    dropJump: [{ id: 'd1', date: '2026-11-15', dropHeight: 30, jumpHeight: 35, flightTime: 530, rsi: 2.1 }],
  } as unknown as Athlete['assessments'];

  const coachHtml = renderToStaticMarkup(
    React.createElement(MetricEvolution, { assessments, compact: true, athleteView: false }),
  );
  assert.match(coachHtml, /Força máxima/);
  assert.match(coachHtml, /210,0 kgf/);
  assert.match(coachHtml, /Força relativa/);
  assert.match(coachHtml, /3,00 kgf\/kg/);
  assert.match(coachHtml, /Peso da Bioimpedância/);
  assert.match(coachHtml, /Força relativa \(kgf\/kg\)/);

  const athleteHtml = renderToStaticMarkup(
    React.createElement(MetricEvolution, { assessments, compact: true, athleteView: true }),
  );
  assert.match(athleteHtml, /Força · IMTP/);
  assert.match(athleteHtml, /Anterior: 2,80 kgf\/kg/);

  const noWeightHtml = renderToStaticMarkup(
    React.createElement(MetricEvolution, {
      assessments: { imtp: [{ id: 'i3', date: '2026-11-15', peakForce: 210 }] } as unknown as Athlete['assessments'],
      compact: true,
      athleteView: true,
    }),
  );
  assert.match(noWeightHtml, /210,0 kgf/);
  assert.match(noWeightHtml, /Informe o peso corporal para calcular/);
});
