import React, { useMemo, useState } from 'react';
import {
  SORENESS_BODY_REGIONS,
  formatSorenessRegionLabel,
  type SorenessPainType,
  type SorenessRegionOption,
  type SorenessSide,
} from '../utils/wellnessSoreness';

interface BodyPainMapProps {
  sorenessType?: SorenessPainType;
  selectedRegions: string[];
  onChange: (nextRegions: string[]) => void;
}

interface BodyZoneShape {
  regionId: string;
  side?: Exclude<SorenessSide, 'Bilateral'>;
  d: string;
  hitD?: string;
}

const FRONT_ZONES: BodyZoneShape[] = [
  // Cervical / Pescoço
  { regionId: 'cervical', d: 'M89,52 L111,52 L113,68 L87,68 Z', hitD: 'M82,48 L118,48 L118,70 L82,70 Z' },
  // Ombros (Direito = esquerda na tela; Esquerdo = direita na tela)
  { regionId: 'shoulder', side: 'Direito', d: 'M85,68 Q62,69 51,84 L50,108 Q64,111 73,96 L76,74 Z' },
  { regionId: 'shoulder', side: 'Esquerdo', d: 'M115,68 Q138,69 149,84 L150,108 Q136,111 127,96 L124,74 Z' },
  // Peitoral
  { regionId: 'chest', d: 'M77,72 L123,72 L126,112 Q100,118 74,112 Z' },
  // Abdômen / Core
  { regionId: 'abdomen', d: 'M75,115 Q100,121 125,115 L123,171 Q100,178 77,171 Z' },
  // Cotovelos (região média do braço)
  { regionId: 'elbow', side: 'Direito', d: 'M46,120 L62,120 L57,154 L41,154 Z', hitD: 'M36,114 L67,114 L63,160 L33,160 Z' },
  { regionId: 'elbow', side: 'Esquerdo', d: 'M138,120 L154,120 L159,154 L143,154 Z', hitD: 'M133,114 L164,114 L167,160 L137,160 Z' },
  // Punho / Mão
  { regionId: 'wrist_hand', side: 'Direito', d: 'M37,168 L51,168 L45,204 Q34,208 28,198 Z', hitD: 'M24,162 L56,162 L52,212 L22,212 Z' },
  { regionId: 'wrist_hand', side: 'Esquerdo', d: 'M149,168 L163,168 L172,198 Q166,208 155,204 Z', hitD: 'M144,162 L176,162 L178,212 L148,212 Z' },
  // Adutores / Virilha
  { regionId: 'adductors', side: 'Direito', d: 'M79,176 L98,182 L94,234 L82,226 Z' },
  { regionId: 'adductors', side: 'Esquerdo', d: 'M121,176 L102,182 L106,234 L118,226 Z' },
  // Quadríceps (Coxa Ant.)
  { regionId: 'quadriceps', side: 'Direito', d: 'M64,177 L78,179 L81,227 L92,237 L90,264 L64,264 Z' },
  { regionId: 'quadriceps', side: 'Esquerdo', d: 'M136,177 L122,179 L119,227 L108,237 L110,264 L136,264 Z' },
  // Joelho
  { regionId: 'knee', side: 'Direito', d: 'M65,267 L91,267 L90,292 L66,292 Z' },
  { regionId: 'knee', side: 'Esquerdo', d: 'M109,267 L135,267 L134,292 L110,292 Z' },
  // Canela / Tíbia
  { regionId: 'shin', side: 'Direito', d: 'M66,295 L90,295 L86,352 L68,352 Z' },
  { regionId: 'shin', side: 'Esquerdo', d: 'M110,295 L134,295 L132,352 L114,352 Z' },
  // Tornozelo / Pé
  { regionId: 'ankle_foot', side: 'Direito', d: 'M67,355 L87,355 L90,384 Q74,392 60,383 Z', hitD: 'M56,350 L93,350 L93,395 L56,395 Z' },
  { regionId: 'ankle_foot', side: 'Esquerdo', d: 'M113,355 L133,355 L140,383 Q126,392 110,384 Z', hitD: 'M107,350 L144,350 L144,395 L107,395 Z' },
];

const BACK_ZONES: BodyZoneShape[] = [
  // Cervical / Pescoço (verso: Esquerdo na esquerda da tela, Direito na direita)
  { regionId: 'cervical', d: 'M89,52 L111,52 L113,68 L87,68 Z', hitD: 'M82,48 L118,48 L118,70 L82,70 Z' },
  // Ombros
  { regionId: 'shoulder', side: 'Esquerdo', d: 'M85,68 Q62,69 51,84 L50,108 Q64,111 73,96 L76,74 Z' },
  { regionId: 'shoulder', side: 'Direito', d: 'M115,68 Q138,69 149,84 L150,108 Q136,111 127,96 L124,74 Z' },
  // Dorsal / Trapézio
  { regionId: 'upper_back', d: 'M76,68 L100,64 L124,68 L127,127 Q100,133 73,127 Z' },
  // Coluna / Lombar
  { regionId: 'lumbar', d: 'M74,130 Q100,136 126,130 L127,171 Q100,176 73,171 Z' },
  // Cotovelos
  { regionId: 'elbow', side: 'Esquerdo', d: 'M46,120 L62,120 L57,154 L41,154 Z', hitD: 'M36,114 L67,114 L63,160 L33,160 Z' },
  { regionId: 'elbow', side: 'Direito', d: 'M138,120 L154,120 L159,154 L143,154 Z', hitD: 'M133,114 L164,114 L167,160 L137,160 Z' },
  // Punho / Mão
  { regionId: 'wrist_hand', side: 'Esquerdo', d: 'M37,168 L51,168 L45,204 Q34,208 28,198 Z', hitD: 'M24,162 L56,162 L52,212 L22,212 Z' },
  { regionId: 'wrist_hand', side: 'Direito', d: 'M149,168 L163,168 L172,198 Q166,208 155,204 Z', hitD: 'M144,162 L176,162 L178,212 L148,212 Z' },
  // Glúteo / Quadril
  { regionId: 'glute_hip', side: 'Esquerdo', d: 'M68,174 L99,174 L99,213 Q81,219 64,209 Z' },
  { regionId: 'glute_hip', side: 'Direito', d: 'M101,174 L132,174 L136,209 Q119,219 101,213 Z' },
  // Isquiotibiais (Coxa Post.)
  { regionId: 'hamstrings', side: 'Esquerdo', d: 'M64,212 Q81,222 97,216 L94,264 L65,264 Z' },
  { regionId: 'hamstrings', side: 'Direito', d: 'M136,212 Q119,222 103,216 L106,264 L135,264 Z' },
  // Joelho (poplíteo)
  { regionId: 'knee', side: 'Esquerdo', d: 'M66,267 L92,267 L91,290 L66,290 Z' },
  { regionId: 'knee', side: 'Direito', d: 'M108,267 L134,267 L134,290 L109,290 Z' },
  // Panturrilha
  { regionId: 'calf', side: 'Esquerdo', d: 'M65,293 L92,293 L87,352 L68,352 Z' },
  { regionId: 'calf', side: 'Direito', d: 'M108,293 L135,293 L132,352 L113,352 Z' },
  // Tornozelo / Pé
  { regionId: 'ankle_foot', side: 'Esquerdo', d: 'M67,355 L87,355 L89,384 Q74,392 61,383 Z', hitD: 'M56,350 L93,350 L93,395 L56,395 Z' },
  { regionId: 'ankle_foot', side: 'Direito', d: 'M113,355 L133,355 L139,383 Q126,392 111,384 Z', hitD: 'M107,350 L144,350 L144,395 L107,395 Z' },
];

export const BodyPainMap: React.FC<BodyPainMapProps> = ({
  sorenessType,
  selectedRegions,
  onChange,
}) => {
  const [tapMode, setTapMode] = useState<'exact' | 'bilateral'>('exact');
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);

  const regionById = useMemo(() => {
    const map = new Map<string, SorenessRegionOption>();
    SORENESS_BODY_REGIONS.forEach((reg) => map.set(reg.id, reg));
    return map;
  }, []);

  const isZoneActive = (zone: BodyZoneShape): boolean => {
    const reg = regionById.get(zone.regionId);
    if (!reg) return false;
    if (!reg.lateral || !zone.side) {
      return selectedRegions.includes(reg.label);
    }
    const sideLabel = formatSorenessRegionLabel(reg, zone.side);
    const bilatLabel = formatSorenessRegionLabel(reg, 'Bilateral');
    return selectedRegions.includes(sideLabel) || selectedRegions.includes(bilatLabel);
  };

  const getZoneLabel = (zone: BodyZoneShape): string => {
    const reg = regionById.get(zone.regionId);
    if (!reg) return '';
    if (!reg.lateral || !zone.side) return reg.label;
    return formatSorenessRegionLabel(reg, tapMode === 'bilateral' ? 'Bilateral' : zone.side);
  };

  const handleToggleZone = (zone: BodyZoneShape) => {
    const reg = regionById.get(zone.regionId);
    if (!reg) return;

    if (!reg.lateral || !zone.side) {
      const exists = selectedRegions.includes(reg.label);
      onChange(
        exists
          ? selectedRegions.filter((r) => r !== reg.label)
          : [...selectedRegions, reg.label],
      );
      return;
    }

    const dirLabel = formatSorenessRegionLabel(reg, 'Direito');
    const esqLabel = formatSorenessRegionLabel(reg, 'Esquerdo');
    const bilatLabel = formatSorenessRegionLabel(reg, 'Bilateral');

    if (tapMode === 'bilateral') {
      const hasBilat = selectedRegions.includes(bilatLabel);
      if (hasBilat) {
        onChange(selectedRegions.filter((r) => r !== bilatLabel));
      } else {
        const cleaned = selectedRegions.filter((r) => r !== dirLabel && r !== esqLabel);
        onChange([...cleaned, bilatLabel]);
      }
      return;
    }

    const clickedSide = zone.side;
    const otherSide: Exclude<SorenessSide, 'Bilateral'> =
      clickedSide === 'Direito' ? 'Esquerdo' : 'Direito';
    const targetLabel = formatSorenessRegionLabel(reg, clickedSide);
    const otherLabel = formatSorenessRegionLabel(reg, otherSide);

    if (selectedRegions.includes(bilatLabel)) {
      const withoutBilat = selectedRegions.filter((r) => r !== bilatLabel);
      onChange(withoutBilat.includes(otherLabel) ? withoutBilat : [...withoutBilat, otherLabel]);
      return;
    }

    if (selectedRegions.includes(targetLabel)) {
      onChange(selectedRegions.filter((r) => r !== targetLabel));
    } else {
      onChange([...selectedRegions, targetLabel]);
    }
  };

  const renderFigure = (
    title: string,
    leftMarker: string,
    rightMarker: string,
    zones: BodyZoneShape[],
    isBack: boolean,
  ) => (
    <div className="lb-bodymap-figure">
      <div className="lb-bodymap-fighead">
        <span>{title}</span>
      </div>
      <svg
        viewBox="0 0 200 404"
        className="w-full h-auto max-h-[340px] select-none touch-manipulation"
        role="group"
        aria-label={`Mapa corporal ${title.toLowerCase()}`}
      >
        {/* Base anatomical silhouette */}
        <g className="lb-bodymap-silhouette" aria-hidden="true">
          <circle cx="100" cy="30" r="19" />
          {/* Arms base (connects shoulder -> elbow -> wrist) */}
          <path d="M51,98 L44,124 L42,152 L39,170 L50,170 L58,150 L62,122 L66,102 Z" />
          <path d="M149,98 L156,124 L158,152 L161,170 L150,170 L142,150 L138,122 L134,102 Z" />
          {/* Subtle spine / midline indicator */}
          {isBack ? (
            <line x1="100" y1="70" x2="100" y2="170" strokeWidth="1.2" strokeDasharray="3 3" />
          ) : (
            <line x1="100" y1="74" x2="100" y2="170" strokeWidth="1" opacity="0.35" />
          )}
        </g>

        {/* Left / Right anatomical markers */}
        <text x="15" y="138" className="lb-bodymap-side" textAnchor="middle">
          {leftMarker}
        </text>
        <text x="185" y="138" className="lb-bodymap-side" textAnchor="middle">
          {rightMarker}
        </text>

        {/* Interactive anatomical zones */}
        {zones.map((zone, idx) => {
          const active = isZoneActive(zone);
          const label = getZoneLabel(zone);
          return (
            <g
              key={`${title}-${zone.regionId}-${zone.side || 'c'}-${idx}`}
              role="button"
              tabIndex={0}
              aria-pressed={active}
              aria-label={label}
              className={`lb-bodymap-zone ${active ? 'is-active' : ''}`}
              onClick={() => handleToggleZone(zone)}
              onMouseEnter={() => setHoveredLabel(label)}
              onMouseLeave={() => setHoveredLabel(null)}
              onFocus={() => setHoveredLabel(label)}
              onBlur={() => setHoveredLabel(null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleToggleZone(zone);
                }
              }}
            >
              <title>{label}</title>
              <path d={zone.d} strokeLinejoin="round" strokeWidth="1.5" />
              {zone.hitD && <path d={zone.hitD} fill="transparent" stroke="none" />}
            </g>
          );
        })}
      </svg>
    </div>
  );

  const tone = sorenessType === 'symptom' ? 'symptom' : 'doms';

  return (
    <div className="lb-bodymap space-y-3 pt-3 border-t border-slate-800/80" data-tone={tone}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <label className="text-[10px] font-black text-white uppercase tracking-widest block">
            Toque no Corpo Onde Há Dor
          </label>
          <p className="text-[10px] text-slate-400 font-medium mt-0.5">
            {hoveredLabel ? `Região: ${hoveredLabel}` : 'Clique direto na frente ou no verso do corpo.'}
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-xl p-1 w-fit"
          role="group"
          aria-label="Modo de seleção lateral"
        >
          <button
            type="button"
            onClick={() => setTapMode('exact')}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all ${
              tapMode === 'exact'
                ? 'bg-[#39FF14] text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Lado exato (D / E)
          </button>
          <button
            type="button"
            onClick={() => setTapMode('bilateral')}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all ${
              tapMode === 'bilateral'
                ? 'bg-[#39FF14] text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Bilateral (2 lados)
          </button>
        </div>
      </div>

      {/* Front and Back Figures Side by Side */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        {renderFigure('Frente', 'D', 'E', FRONT_ZONES, false)}
        {renderFigure('Verso', 'E', 'D', BACK_ZONES, true)}
      </div>

      {/* Selected regions feedback & 1-tap remove */}
      {selectedRegions.length > 0 && (
        <div className="space-y-1.5 p-2.5 rounded-2xl bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
              Regiões marcadas ({selectedRegions.length})
            </span>
            {selectedRegions.length > 1 && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-[9px] font-black text-slate-400 hover:text-white uppercase underline"
              >
                Limpar tudo
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {selectedRegions.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => onChange(selectedRegions.filter((r) => r !== item))}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-black border transition-all ${
                  tone === 'symptom'
                    ? 'bg-rose-500/20 border-rose-500/40 text-rose-200 hover:bg-rose-500/30'
                    : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200 hover:bg-emerald-500/25'
                }`}
              >
                <span>{item}</span>
                <span className="text-xs leading-none opacity-80">×</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Optional compact text-list fallback kept collapsed */}
      <details className="pt-1">
        <summary className="cursor-pointer text-[10px] font-bold text-slate-400 hover:text-white select-none">
          Prefere escolher pelo nome da região? Ver lista rápida
        </summary>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {SORENESS_BODY_REGIONS.map((reg) => {
            const label = formatSorenessRegionLabel(
              reg,
              tapMode === 'bilateral' ? 'Bilateral' : 'Direito',
            );
            const active = reg.lateral
              ? selectedRegions.some((r) => r.startsWith(`${reg.label} (`))
              : selectedRegions.includes(reg.label);
            return (
              <button
                key={reg.id}
                type="button"
                onClick={() => {
                  if (!reg.lateral) {
                    const exists = selectedRegions.includes(reg.label);
                    onChange(
                      exists
                        ? selectedRegions.filter((r) => r !== reg.label)
                        : [...selectedRegions, reg.label],
                    );
                    return;
                  }
                  const bilat = formatSorenessRegionLabel(reg, 'Bilateral');
                  const dir = formatSorenessRegionLabel(reg, 'Direito');
                  const esq = formatSorenessRegionLabel(reg, 'Esquerdo');
                  if (active) {
                    onChange(
                      selectedRegions.filter(
                        (r) => r !== bilat && r !== dir && r !== esq,
                      ),
                    );
                  } else {
                    onChange([...selectedRegions, tapMode === 'bilateral' ? bilat : label]);
                  }
                }}
                className={`px-2.5 py-1.5 rounded-xl text-[10px] font-bold border transition-all ${
                  active
                    ? tone === 'symptom'
                      ? 'bg-rose-500/25 border-rose-400 text-white'
                      : 'bg-[#39FF14]/20 border-[#39FF14]/60 text-[#39FF14]'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-600 hover:text-white'
                }`}
              >
                {reg.label}
              </button>
            );
          })}
        </div>
      </details>
    </div>
  );
};

export default BodyPainMap;
