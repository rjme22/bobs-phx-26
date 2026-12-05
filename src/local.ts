import { initialSettings } from './model';
import type { Settings, ScoreMap } from './model';

const KEY = 'bobs-phx-local-demo-v1';
export type LocalTournament = { settings: Settings; scores: ScoreMap };
export function loadDemo(): LocalTournament {
  const stored = localStorage.getItem(KEY);
  if (!stored) return { settings: initialSettings(), scores: {} };
  const value: unknown = JSON.parse(stored);
  if (!value || typeof value !== 'object' || !('settings' in value) || !('scores' in value)) throw new Error('Local demo data is invalid. Clear only bobs-phx-local-demo-v1 from browser storage to start again.');
  return value as LocalTournament;
}
export function saveDemo(value: LocalTournament): void {
  localStorage.setItem(KEY, JSON.stringify(value));
}
