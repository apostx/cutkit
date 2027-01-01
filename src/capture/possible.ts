/** Kamerafelvétel súgógéppel: telefonon is megy, ha a böngésző tud rögzíteni és a saját tárhelyére írni. */
export const canRecordCamera = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices && !!navigator.storage?.getDirectory
  && typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype;

/** Telefonon és régi böngészőben nincs képernyőfelvétel. */
export const canRecordScreen = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices;
