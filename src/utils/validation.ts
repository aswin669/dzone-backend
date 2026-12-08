import { z } from 'zod';

/**
 * Normalizes store query/body values so both kebab-case ("dream-moto", "dream-decore")
 * and uppercase/underscore ("DREAM_MOTO", "DREAM_DECORE") are accepted consistently.
 */
export const normalizedStoreSchema = z.preprocess((val) => {
  if (typeof val === 'string') {
    const upper = val.trim().toUpperCase();
    if (upper === 'DREAM_MOTO' || upper === 'DREAM-MOTO') return 'dream-moto';
    if (upper === 'DREAM_DECORE' || upper === 'DREAM-DECORE') {
      return 'dream-decore';
    }
  }
  return val;
}, z.enum(['dream-moto', 'dream-decore']));
