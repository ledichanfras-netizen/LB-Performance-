import { normalizeExerciseLaterality } from './exerciseLaterality';

export interface SyncableExercise {
  id: string;
  name: string;
  updatedAt?: string;
  videoUrl?: string;
  imageUrl?: string;
  [key: string]: any;
}

export interface ExerciseLibraryState<T extends SyncableExercise = SyncableExercise> {
  customExercises: T[];
  deletedExerciseIds: string[];
  updatedAt?: string | null;
}

export function normalizeExerciseName(name: string | undefined | null): string {
  if (typeof name !== 'string') return '';
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeMediaUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/html')
  ) {
    return undefined;
  }
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('/') ||
    lower.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return undefined;
}

function parseTimestamp(value: unknown): number {
  if (typeof value !== 'string' || !value.trim()) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function richnessScore(ex: SyncableExercise): number {
  let score = 0;
  if (isNonEmptyString(ex.videoUrl)) score += 10;
  if (isNonEmptyString(ex.imageUrl)) score += 6;
  if (isNonEmptyString(ex.physiologicalGoal)) score += 2;
  if (isNonEmptyString(ex.scientificEvidence)) score += 2;
  if (Array.isArray(ex.benefits) && ex.benefits.length > 0) score += 1;
  if (Array.isArray(ex.executionSteps) && ex.executionSteps.length > 0) score += 1;
  if (ex.updatedAt) score += 1;
  return score;
}

function mergeTwoExercises<T extends SyncableExercise>(a: T, b: T, preferId?: string): T {
  const tsA = parseTimestamp(a.updatedAt);
  const tsB = parseTimestamp(b.updatedAt);
  let primary = a;
  let secondary = b;

  if (preferId && b.id === preferId && a.id !== preferId) {
    primary = b;
    secondary = a;
  } else if (preferId && a.id === preferId && b.id !== preferId) {
    primary = a;
    secondary = b;
  } else if (tsB !== tsA) {
    primary = tsB > tsA ? b : a;
    secondary = tsB > tsA ? a : b;
  } else if (richnessScore(b) > richnessScore(a)) {
    primary = b;
    secondary = a;
  }

  const merged: any = { ...secondary, ...primary };
  for (const key of Object.keys(secondary)) {
    const pVal = (primary as any)[key];
    const sVal = (secondary as any)[key];
    if ((pVal === undefined || pVal === null || pVal === '') && sVal !== undefined && sVal !== null && sVal !== '') {
      merged[key] = sVal;
    } else if (Array.isArray(pVal) && pVal.length === 0 && Array.isArray(sVal) && sVal.length > 0) {
      merged[key] = sVal;
    }
  }
  if (preferId) merged.id = preferId;
  const cleanVideo = sanitizeMediaUrl(merged.videoUrl);
  const cleanImage = sanitizeMediaUrl(merged.imageUrl);
  if (cleanVideo !== undefined) merged.videoUrl = cleanVideo;
  else delete merged.videoUrl;
  if (cleanImage !== undefined) merged.imageUrl = cleanImage;
  else delete merged.imageUrl;

  return normalizeExerciseLaterality(merged) as T;
}

export function sanitizeCustomExercise<T extends SyncableExercise>(raw: any): T | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!id || id.length > 200 || !name || name.length > 240) return null;

  const cleaned: any = {
    ...raw,
    id,
    name,
  };
  const cleanVideo = sanitizeMediaUrl(cleaned.videoUrl);
  if (cleanVideo !== undefined) cleaned.videoUrl = cleanVideo;
  else delete cleaned.videoUrl;
  const cleanImage = sanitizeMediaUrl(cleaned.imageUrl);
  if (cleanImage !== undefined) cleaned.imageUrl = cleanImage;
  else delete cleaned.imageUrl;

  return normalizeExerciseLaterality(cleaned) as T;
}

export function dedupeCustomExercises<T extends SyncableExercise>(
  rawList: unknown,
  deletedIds: Iterable<string> = [],
  builtInIds?: ReadonlySet<string>
): { customExercises: T[]; droppedDuplicateIds: string[] } {
  const deletedSet = new Set(Array.from(deletedIds).filter((id) => typeof id === 'string' && id.trim().length > 0));
  const list = Array.isArray(rawList) ? rawList : [];
  const byId = new Map<string, T>();

  for (const item of list) {
    const clean = sanitizeCustomExercise<T>(item);
    if (!clean || deletedSet.has(clean.id)) continue;
    const existing = byId.get(clean.id);
    byId.set(clean.id, existing ? mergeTwoExercises(existing, clean, clean.id) : clean);
  }

  const byNormalizedName = new Map<string, T>();
  const droppedDuplicateIds: string[] = [];

  for (const item of byId.values()) {
    const normName = normalizeExerciseName(item.name);
    if (!normName) continue;
    const existing = byNormalizedName.get(normName);
    if (!existing) {
      byNormalizedName.set(normName, item);
      continue;
    }

    const existingIsBuiltIn = Boolean(builtInIds?.has(existing.id));
    const itemIsBuiltIn = Boolean(builtInIds?.has(item.id));
    const preferId = itemIsBuiltIn && !existingIsBuiltIn
      ? item.id
      : existingIsBuiltIn && !itemIsBuiltIn
      ? existing.id
      : parseTimestamp(item.updatedAt) > parseTimestamp(existing.updatedAt)
      ? item.id
      : existing.id;

    const merged = mergeTwoExercises(existing, item, preferId);
    const droppedId = merged.id === existing.id ? item.id : existing.id;
    if (droppedId && droppedId !== merged.id) {
      droppedDuplicateIds.push(droppedId);
    }
    byNormalizedName.set(normName, merged);
  }

  return {
    customExercises: Array.from(byNormalizedName.values()),
    droppedDuplicateIds,
  };
}

export function dedupeDeletedIds(rawIds: unknown): string[] {
  if (!Array.isArray(rawIds)) return [];
  const seen = new Set<string>();
  for (const id of rawIds) {
    if (typeof id === 'string') {
      const trimmed = id.trim();
      if (trimmed && trimmed.length <= 200) seen.add(trimmed);
    }
  }
  return Array.from(seen);
}

/**
 * Bidirectional merge across two devices/server without losing unsynced local additions
 * and without creating duplicate exercises by ID or normalized name.
 */
export function mergeExerciseLibraries<T extends SyncableExercise>(
  localState: Partial<ExerciseLibraryState<T>> | null | undefined,
  remoteState: Partial<ExerciseLibraryState<T>> | null | undefined,
  builtInIds?: ReadonlySet<string>
): { customExercises: T[]; deletedExerciseIds: string[] } {
  const localDeleted = dedupeDeletedIds(localState?.deletedExerciseIds);
  const remoteDeleted = dedupeDeletedIds(remoteState?.deletedExerciseIds);
  const deletedSet = new Set<string>([...remoteDeleted, ...localDeleted]);

  const localCustom = Array.isArray(localState?.customExercises) ? localState!.customExercises : [];
  const remoteCustom = Array.isArray(remoteState?.customExercises) ? remoteState!.customExercises : [];

  // Combine remote first, then local so local overrides with newer updatedAt or richer fields merge cleanly
  const { customExercises } = dedupeCustomExercises<T>(
    [...remoteCustom, ...localCustom],
    deletedSet,
    builtInIds
  );

  return {
    customExercises,
    deletedExerciseIds: Array.from(deletedSet),
  };
}

export function serializeExerciseLibrarySignature(
  customExercises: SyncableExercise[],
  deletedExerciseIds: string[]
): string {
  const sortedCustom = [...customExercises]
    .map((ex) => ({
      id: ex.id,
      name: normalizeExerciseName(ex.name),
      rawName: ex.name,
      category: ex.category || '',
      muscleGroup: ex.muscleGroup || '',
      videoUrl: ex.videoUrl || '',
      imageUrl: ex.imageUrl || '',
      defaultSets: ex.defaultSets ?? null,
      defaultReps: ex.defaultReps ?? '',
      defaultWeight: ex.defaultWeight ?? '',
      lateralType: ex.lateralType || '',
      updatedAt: ex.updatedAt || '',
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const sortedDeleted = [...new Set(deletedExerciseIds)].sort();
  return JSON.stringify({ c: sortedCustom, d: sortedDeleted });
}

export function buildCombinedExerciseLibrary<T extends SyncableExercise>(
  builtInList: readonly T[],
  customList: readonly T[],
  deletedIds: readonly string[]
): T[] {
  const deletedSet = new Set(deletedIds);
  const builtInIds = new Set(builtInList.map((b) => b.id));
  const { customExercises } = dedupeCustomExercises<T>(customList, deletedSet, builtInIds);

  const customById = new Map(customExercises.map((ex) => [ex.id, ex]));
  const customByName = new Map(
    customExercises
      .filter((ex) => !builtInIds.has(ex.id))
      .map((ex) => [normalizeExerciseName(ex.name), ex])
  );

  const list: T[] = [];
  const includedNames = new Set<string>();
  const includedIds = new Set<string>();

  for (const builtIn of builtInList) {
    if (deletedSet.has(builtIn.id)) continue;
    const norm = normalizeExerciseName(builtIn.name);
    let chosen: T = builtIn;
    if (customById.has(builtIn.id)) {
      chosen = customById.get(builtIn.id)!;
    } else if (norm && customByName.has(norm)) {
      chosen = mergeTwoExercises(builtIn, customByName.get(norm)!, builtIn.id);
    }
    const chosenNorm = normalizeExerciseName(chosen.name);
    if (chosenNorm && includedNames.has(chosenNorm)) continue;
    if (chosenNorm) includedNames.add(chosenNorm);
    includedIds.add(chosen.id);
    list.push(chosen);
  }

  for (const custom of customExercises) {
    if (deletedSet.has(custom.id) || includedIds.has(custom.id)) continue;
    const norm = normalizeExerciseName(custom.name);
    if (norm && includedNames.has(norm)) continue;
    if (norm) includedNames.add(norm);
    includedIds.add(custom.id);
    list.push(custom);
  }

  return list;
}
