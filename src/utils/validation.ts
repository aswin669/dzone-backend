import { z } from 'zod';

/**
 * Normalizes store query/body values so both kebab-case ("d-zone", "dream-moto", "dream-decore")
 * and uppercase/underscore ("D_ZONE", "DREAM_MOTO", "DREAM_DECORE") are accepted consistently.
 */
export const normalizedStoreSchema = z.preprocess((val) => {
  if (typeof val === 'string') {
    const upper = val.trim().toUpperCase();
    if (upper === 'D_ZONE' || upper === 'D-ZONE' || upper === 'DZONE') {
      return 'd-zone';
    }
    if (upper === 'DREAM_MOTO' || upper === 'DREAM-MOTO') return 'dream-moto';
    if (upper === 'DREAM_DECORE' || upper === 'DREAM-DECORE') {
      return 'dream-decore';
    }
  }
  return val;
}, z.enum(['d-zone', 'dream-moto', 'dream-decore']));
