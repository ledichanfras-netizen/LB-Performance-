import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ComprehensiveReassessmentReport from '../src/components/ComprehensiveReassessmentReport';
import { generateComprehensiveReassessmentReport } from '../src/utils/comprehensiveReassessment';
import type { Athlete } from '../src/types';

test('synthesizes multi-assessment pros and cons with exact metrics and Brazilian dates', () => {
  const athlete = {
    id: 'mari',
    name: 'Mari',
    modality: 'Futebol',
    weight: 62,
    assessments: {
      imtp: [
        { id: 'i1', date: '2026-09-01', peakForce: 155, weight: 62, relativePeakForce: 2.5 },
        { id: 'i2', date: '2026-11-20', peakForce: 173.6 },
      ],
      dropJump: [
        { id: 'd1', date: '2026-09-01', dropHeight: 30, jumpHeight: 20, flightTime: 400, rsi: 1.5 },
        { id: 'd2', date: '2026-11-20', dropHeight: 30, jumpHeight: 21.3, flightTime: 416, rsi: 1.35 },
      ],
      cmj: [
        { id: 'c1', date: '2026-09-01', height: 32, power: 2400, depth: 30, flightTime: 510 },
        { id: 'c2', date: '2026-11-20', height: 35.2, power: 2600, depth: 30, flightTime: 535 },
      ],
    },
  } as unknown as Athlete;

  const report = generateComprehensiveReassessmentReport(athlete);
  assert.equal(report.items.length, 3);
  assert.equal(report.totalAssessmentsCount, 6);
  const dj = report.items.find((i) => i.key === 'dropJump');
  assert.equal(dj?.currentValueFormatted, '1.35 RSI');
  assert.equal(dj?.latestDateFormatted, '20/11/2026');
  assert.equal(dj?.status, 'negative');
  assert.ok(report.executiveSummary.pros.some((p) => p.includes('IMTP') && p.includes('CMJ') || p.includes('IMTP')));
  assert.ok(report.executiveSummary.cons.some((c) => c.includes('1.35 RSI')));
});

test('ComprehensiveReassessmentReport renders standard LB logo header, technical footer, and export controls', () => {
  const athlete = {
    id: 'mari',
    name: 'Mari',
    modality: 'Futebol',
    assessments: {
      cmj: [{ id: 'c1', date: '2026-11-20', height: 35.2, power: 2600, depth: 30, flightTime: 535 }],
    },
  } as unknown as Athlete;

  const html = renderToStaticMarkup(React.createElement(ComprehensiveReassessmentReport, { athlete }));
  assert.match(html, /src="\/pwa-192x192\.svg"/);
  assert.match(html, /Elite Performance Lab/);
  assert.match(html, /Responsável Técnico/);
  assert.match(html, /Prof\. Leandro Barbosa \(036202-G\/PR\)/);
  assert.match(html, /LB HUB v3\.0 • ELITE PERFORMANCE/);
  assert.match(html, /Página 1 de 1/);
  assert.match(html, /Baixar JPEG/);
  assert.match(html, /Imprimir \/ PDF/);
});

test('displays bilateral D/E isometric strength, asymmetries, I/Q index, and per-muscle gains/losses without summing', () => {
  const athlete = {
    id: 'mari',
    name: 'Mari Paiva',
    modality: 'Tênis',
    assessments: {
      isometricStrength: [
        {
          id: 'iso1',
          date: '2026-01-13',
          quadricepsR: 48.0,
          quadricepsL: 45.0,
          hamstringsR: 26.0,
          hamstringsL: 25.0,
        },
        {
          id: 'iso2',
          date: '2026-11-29',
          quadricepsR: 52.0,
          quadricepsL: 42.0,
          hamstringsR: 29.0,
          hamstringsL: 21.12,
        },
      ],
    },
  } as unknown as Athlete;

  const report = generateComprehensiveReassessmentReport(athlete);
  const iso = report.items.find((i) => i.key === 'isometricStrength');
  assert.ok(iso?.isometricDetails);

  // Sum (52 + 42 + 29 + 21.12 = 144.12) must NEVER appear anywhere
  assert.ok(!iso.currentValueFormatted.includes('144.12'));
  assert.ok(!iso.currentValueFormatted.includes('kgf total'));
  assert.ok(!iso.insight.includes('144.12'));

  assert.equal(iso.isometricDetails.quadriceps.right.current, 52.0);
  assert.equal(iso.isometricDetails.quadriceps.left.current, 42.0);
  assert.equal(iso.isometricDetails.quadriceps.asymmetryPercent, 19.2);
  assert.equal(iso.isometricDetails.hamstrings.right.current, 29.0);
  assert.equal(iso.isometricDetails.hamstrings.left.current, 21.12);
  assert.equal(iso.isometricDetails.hamstrings.asymmetryPercent, 27.2);
  assert.equal(iso.isometricDetails.iqRatio.rightPercent, 55.8);
  assert.equal(iso.isometricDetails.iqRatio.rightStatus, 'Ideal');
  assert.equal(iso.isometricDetails.iqRatio.leftPercent, 50.3);
  assert.equal(iso.isometricDetails.iqRatio.leftStatus, 'Ideal');

  assert.ok(report.executiveSummary.pros.some((p) => p.includes('Quad D') && p.includes('Isquios D')));
  assert.ok(report.executiveSummary.pros.some((p) => p.includes('Índice I/Q D 55.8%')));
  assert.ok(report.executiveSummary.cons.some((c) => c.includes('Quad E') && c.includes('Isquios E')));
  assert.ok(report.executiveSummary.cons.some((c) => c.includes('19.2%') && c.includes('27.2%')));

  const html = renderToStaticMarkup(React.createElement(ComprehensiveReassessmentReport, { athlete }));
  assert.ok(!html.includes('144.12'));
  assert.ok(!html.includes('kgf total'));
  assert.match(html, /Direito \(D\):.*52\.0 kgf/);
  assert.match(html, /Esquerdo \(E\):.*42\.0 kgf/);
  assert.match(html, /Direito \(D\):.*29\.0 kgf/);
  assert.match(html, /Esquerdo \(E\):.*21\.12 kgf/);
  assert.match(html, /Assim: 19\.2%/);
  assert.match(html, /Assim: 27\.2%/);
  assert.match(html, /Índice I\/Q/);
  assert.match(html, /55\.8%/);
  assert.match(html, /50\.3%/);
});

