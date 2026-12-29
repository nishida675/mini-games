import { ANIMALS, type AnimalId } from './animals';
import { uid } from './rng';

export interface Profile {
  name: string;
  animal: AnimalId;
}

const KEY = 'sp-profile';

export function loadProfile(): Profile | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (p && typeof p.name === 'string' && ANIMALS.some((a) => a.id === p.animal)) return p;
  } catch {
    /* ignore */
  }
  return null;
}

export function saveProfile(p: Profile) {
  localStorage.setItem(KEY, JSON.stringify(p));
}

/** プレイヤーID。タブごと(sessionStorage)に持つので、リロードしても同じIDで再接続できる */
export function myPlayerId(): string {
  let id = sessionStorage.getItem('sp-pid');
  if (!id) {
    id = uid();
    sessionStorage.setItem('sp-pid', id);
  }
  return id;
}
