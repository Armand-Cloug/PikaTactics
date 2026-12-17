import type { MapDefinition } from '../schema';

/**
 * CARTE FICTIVE — n'existe pas dans Counter-Strike 2.
 *
 * Disposition inventée pour le développement et les tests du Tactical Board :
 * deux sites, un milieu, deux spawns. Elle ne reproduit aucune carte officielle
 * et n'utilise aucune ressource de Valve. Le fond est dessiné à partir des
 * polygones (aucune image).
 */
export const devTrainingGrounds = {
  id: 'dev-training-grounds',
  kind: 'fictional',
  name: { fr: 'Terrain d’entraînement (fictif)', en: 'Training Grounds (fictional)' },
  coordinateSpace: { width: 1024, height: 1024 },
  background: null,
  outline: [
    [96, 96],
    [928, 96],
    [928, 928],
    [96, 928],
  ],
  zones: [
    {
      id: 't-spawn',
      type: 't-spawn',
      label: { fr: 'Spawn T', en: 'T spawn' },
      polygon: [
        [416, 816],
        [608, 816],
        [608, 912],
        [416, 912],
      ],
    },
    {
      id: 'ct-spawn',
      type: 'ct-spawn',
      label: { fr: 'Spawn CT', en: 'CT spawn' },
      polygon: [
        [416, 112],
        [608, 112],
        [608, 208],
        [416, 208],
      ],
    },
    {
      id: 'site-a',
      type: 'bombsite',
      label: { fr: 'Site A', en: 'Site A' },
      polygon: [
        [128, 160],
        [336, 160],
        [336, 368],
        [128, 368],
      ],
    },
    {
      id: 'site-b',
      type: 'bombsite',
      label: { fr: 'Site B', en: 'Site B' },
      polygon: [
        [688, 160],
        [896, 160],
        [896, 368],
        [688, 368],
      ],
    },
    {
      id: 'middle',
      type: 'area',
      label: { fr: 'Milieu', en: 'Middle' },
      polygon: [
        [432, 400],
        [592, 400],
        [592, 640],
        [432, 640],
      ],
    },
  ],
  callouts: [
    {
      id: 'a-long',
      label: { fr: 'Long A', en: 'A long' },
      polygon: [
        [128, 400],
        [224, 400],
        [224, 784],
        [128, 784],
      ],
    },
    {
      id: 'a-short',
      label: { fr: 'Court A', en: 'A short' },
      polygon: [
        [256, 400],
        [400, 400],
        [400, 496],
        [256, 496],
      ],
    },
    {
      id: 'b-tunnels',
      label: { fr: 'Tunnels B', en: 'B tunnels' },
      polygon: [
        [800, 400],
        [896, 400],
        [896, 784],
        [800, 784],
      ],
    },
    {
      id: 'b-window',
      label: { fr: 'Fenêtre B', en: 'B window' },
      polygon: [
        [624, 400],
        [768, 400],
        [768, 496],
        [624, 496],
      ],
    },
    {
      id: 'ct-connector',
      label: { fr: 'Connecteur CT', en: 'CT connector' },
      polygon: [
        [352, 224],
        [672, 224],
        [672, 320],
        [352, 320],
      ],
    },
    {
      id: 't-lobby',
      label: { fr: 'Hall T', en: 'T lobby' },
      polygon: [
        [256, 688],
        [768, 688],
        [768, 784],
        [256, 784],
      ],
    },
  ],
} satisfies MapDefinition;
