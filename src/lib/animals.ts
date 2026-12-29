export type AnimalId = 'bear' | 'rabbit' | 'cat' | 'dog' | 'penguin' | 'fox' | 'panda' | 'frog';

export interface AnimalInfo {
  id: AnimalId;
  name: string;
  color: string;
}

export const ANIMALS: AnimalInfo[] = [
  { id: 'bear', name: 'くま', color: '#a86b3c' },
  { id: 'rabbit', name: 'うさぎ', color: '#f07aa8' },
  { id: 'cat', name: 'ねこ', color: '#f39a2b' },
  { id: 'dog', name: 'いぬ', color: '#e0b52f' },
  { id: 'penguin', name: 'ペンギン', color: '#3fa7e0' },
  { id: 'fox', name: 'きつね', color: '#e5533d' },
  { id: 'panda', name: 'パンダ', color: '#3c9a52' },
  { id: 'frog', name: 'かえる', color: '#7cc84a' },
];

export const animalInfo = (id: AnimalId): AnimalInfo => ANIMALS.find((a) => a.id === id) ?? ANIMALS[0];
