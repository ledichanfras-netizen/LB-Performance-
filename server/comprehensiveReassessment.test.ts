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
