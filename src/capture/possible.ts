/** Telefonon és régi böngészőben nincs képernyőfelvétel. */
export const canRecordScreen = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices;
