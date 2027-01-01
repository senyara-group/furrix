import type { Animal, Shelter } from './model';

// Structures et animaux inventés pour le mode de développement uniquement.
export const shelters: Shelter[] = [
  { id: 'demo-1', name: 'Refuge des Prés (fictif)', city: 'Valenciennes', reviewed: true },
  { id: 'demo-2', name: 'Maison des Pattes (fictif)', city: 'Lille', reviewed: true },
  { id: 'demo-3', name: 'Structure en attente (fictive)', city: 'Lille', reviewed: false },
];
export const animals: Animal[] = [
  { id: 'nova', shelterId: 'demo-1', name: 'Nova', species: 'Chien', breed: 'Croisée', ageWeeks: 104, ageLabel: '2 ans', sex: 'Femelle', reviewed: true, description: 'Aime les promenades tranquilles et les jeux de recherche. Une rencontre permettra de parler de son rythme de vie.' },
  { id: 'moka', shelterId: 'demo-1', name: 'Moka', species: 'Chat', breed: 'Européen', ageWeeks: 156, ageLabel: '3 ans', sex: 'Mâle', reviewed: true, description: 'Curieux, il apprécie les endroits calmes et les jeux à son rythme.' },
  { id: 'plume', shelterId: 'demo-2', name: 'Plume', species: 'Lapin', breed: 'Croisée', ageWeeks: 52, ageLabel: '1 an', sex: 'Femelle', reviewed: true, description: 'Recherche un espace adapté, du foin à volonté et une présence attentive.' },
  { id: 'oscar', shelterId: 'demo-2', name: 'Oscar', species: 'Chien', breed: 'Croisé', ageWeeks: 208, ageLabel: '4 ans', sex: 'Mâle', reviewed: true, description: 'Sociable et posé, il aime découvrir de nouveaux chemins.' },
  { id: 'pending', shelterId: 'demo-3', name: 'Fiche non contrôlée', species: 'Chat', breed: 'Européen', ageWeeks: 52, ageLabel: '1 an', sex: 'Femelle', reviewed: false, description: '' },
  { id: 'young', shelterId: 'demo-1', name: 'Fiche trop jeune', species: 'Chien', breed: 'Croisée', ageWeeks: 6, ageLabel: '6 semaines', sex: 'Femelle', reviewed: true, description: '' },
];
