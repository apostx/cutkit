import {
  BlobSource, Input, MATROSKA, MP4, QTFF, WEBM,
  type InputAudioTrack, type InputVideoTrack,
} from 'mediabunny';

export interface OpenMedia {
  input: Input;
  video: InputVideoTrack;
  audio: InputAudioTrack | null;
}

/**
 * Megnyit egy videót. A BlobSource csak a szükséges bájtokat olvassa fel a lemezről,
 * ezért a fájl mérete (akár több tíz GB) nem számít a memóriának.
 */
export async function openMedia(file: Blob): Promise<OpenMedia> {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, WEBM, MATROSKA] });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('Ebben a fájlban nincs videósáv.');
    const audio = await input.getPrimaryAudioTrack();
    return { input, video, audio };
  } catch (error) {
    input.dispose();
    throw error;
  }
}
