import { isPhone } from '../device';
import { createManager, type ModuleStatus } from '../module/manager';
import { MODEL_BYTES, hasModel, removeModel } from './model';

export type SpeechStatus = ModuleStatus;

export const speech = createManager({ has: hasModel, remove: removeModel }, () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
export const deleteSpeech = speech.remove;

export const speechBytes = MODEL_BYTES;
/** Telefonon nem fér el a memóriában (kb. 2,5 GB). */
export const speechPossible = () => !isPhone() && typeof WebAssembly !== 'undefined' && !!navigator.storage?.getDirectory;
