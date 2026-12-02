import type { WellnessEntry } from '../types';

export type SorenessPainType = 'doms' | 'symptom';
export type SorenessSide = 'Bilateral' | 'Direito' | 'Esquerdo';

export interface SorenessRegionOption {
  id: string;
  label: string;
  category: 'Inferiores' | 'Tronco' | 'Superiores';
  lateral: boolean;
}

export const SORENESS_PAIN_TYPE_META: Record<
  SorenessPainType,
  { label: string; shortLabel: string; description: string }
> = {
  doms: {
    label: 'Dor Muscular Tardia (DOMS)',
    shortLabel: 'Dor Tardia (DOMS)',
    description: 'Desconforto muscular difuso esperado após treino ou adaptação de carga.',
  },
  symptom: {
    label: 'Dor Sintoma / Alerta',
    shortLabel: 'Dor Sintoma',
    description: 'Dor localizada, articular, tendínea ou aguda que requer avaliação técnica/fisio.',
  },
};

export const SORENESS_SIDE_OPTIONS: Array<{ value: SorenessSide; short: string; label: string }> = [
  { value: 'Bilateral', short: 'Bilat.', label: 'Bilateral' },
  { value: 'Direito', short: 'Dir.', label: 'Direito' },
  { value: 'Esquerdo', short: 'Esq.', label: 'Esquerdo' },
];

export const SORENESS_BODY_REGIONS: SorenessRegionOption[] = [
  { id: 'quadriceps', label: 'Quadríceps (Coxa Ant.)', category: 'Inferiores', lateral: true },
  { id: 'hamstrings', label: 'Isquiotibiais (Coxa Post.)', category: 'Inferiores', lateral: true },
  { id: 'adductors', label: 'Adutores / Virilha', category: 'Inferiores', lateral: true },
  { id: 'glute_hip', label: 'Glúteo / Quadril', category: 'Inferiores', lateral: true },
  { id: 'knee', label: 'Joelho', category: 'Inferiores', lateral: true },
  { id: 'calf', label: 'Panturrilha', category: 'Inferiores', lateral: true },
  { id: 'shin', label: 'Canela / Tíbia', category: 'Inferiores', lateral: true },
  { id: 'ankle_foot', label: 'Tornozelo / Pé', category: 'Inferiores', lateral: true },
  { id: 'lumbar', label: 'Coluna / Lombar', category: 'Tronco', lateral: false },
  { id: 'cervical', label: 'Cervical / Pescoço', category: 'Tronco', lateral: false },
  { id: 'upper_back', label: 'Dorsal / Trapézio', category: 'Tronco', lateral: false },
  { id: 'abdomen', label: 'Abdômen / Core', category: 'Tronco', lateral: false },
  { id: 'chest', label: 'Peitoral', category: 'Tronco', lateral: false },
  { id: 'shoulder', label: 'Ombro', category: 'Superiores', lateral: true },
  { id: 'elbow', label: 'Cotovelo', category: 'Superiores', lateral: true },
  { id: 'wrist_hand', label: 'Punho / Mão', category: 'Superiores', lateral: true },
];

export function formatSorenessRegionLabel(region: SorenessRegionOption, side: SorenessSide): string {
  if (!region.lateral) return region.label;
  const sideShort = side === 'Direito' ? 'Dir.' : side === 'Esquerdo' ? 'Esq.' : 'Bilat.';
  return `${region.label} (${sideShort})`;
}

export function normalizeSorenessType(value: unknown): SorenessPainType | undefined {
  return value === 'doms' || value === 'symptom' ? value : undefined;
}

export function normalizeSorenessRegions(value: unknown): string[] {
  let rawList: unknown[] = [];
  if (Array.isArray(value)) {
    rawList = value;
  } else if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) rawList = parsed;
    } catch {
      rawList = value.split(',').map((s) => s.trim());
    }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 30) break;
  }
  return out;
}

export function formatSorenessSummary(
  entry?: Pick<WellnessEntry, 'soreness' | 'sorenessType' | 'sorenessRegions' | 'sorenessNotes'> | null,
): string | null {
  if (!entry || !entry.soreness || entry.soreness <= 0) return null;
  const type = normalizeSorenessType(entry.sorenessType);
  const regions = normalizeSorenessRegions(entry.sorenessRegions);
  const notes = typeof entry.sorenessNotes === 'string' ? entry.sorenessNotes.trim() : '';
  const parts: string[] = [];
  if (type) parts.push(SORENESS_PAIN_TYPE_META[type].shortLabel);
  if (regions.length > 0) parts.push(regions.join(', '));
  if (notes) parts.push(`Obs: ${notes}`);
  return parts.length > 0 ? parts.join(' • ') : null;
}
