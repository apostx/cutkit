import { EncodedPacketSink, type InputVideoTrack } from 'mediabunny';

/**
 * A [from, to) közötti képkockák, pontosan úgy, ahogy a dekódoló adja. A Mediabunny Androidon minden
 * kockát átrajzol egy vászonra; az RGB-n át megváltozna a színtartomány, és az illesztésnél ugrana a kép.
 * A kapott kockát a hívónak kell lezárnia.
 */
export async function* rawFrames(track: InputVideoTrack, from: number, to: number): AsyncGenerator<VideoFrame, void, void> {
  const sink = new EncodedPacketSink(track);
  const start = (await sink.getKeyPacket(from)) ?? (await sink.getFirstKeyPacket());
  if (!start) return;
  // Dekódolási sorrendben az utolsó csomag, amire még szükség van.
  // Nyílt GOP-nál a következő kulcskocka után is jöhet olyan kocka, ami még előtte jelenik meg.
  let last = start.sequenceNumber;
  let end: number | null = null;
  const metaStart = (await sink.getKeyPacket(start.timestamp + 1e-6, { metadataOnly: true }))!;
  for await (const packet of sink.packets(metaStart, undefined, { metadataOnly: true })) {
    if (end !== null && packet.timestamp > end) break;
    if (packet.type === 'key' && packet.timestamp >= to) end ??= packet.timestamp;
    if (packet.timestamp < to) last = packet.sequenceNumber;
  }

  const ready: VideoFrame[] = [];
  let failure: unknown = null;
  let wake = () => {};
  const decoder = new VideoDecoder({
    output: (frame) => {
      ready.push(frame);
      wake();
    },
    error: (error) => {
      failure = error;
      wake();
    },
  });
  decoder.configure((await track.getDecoderConfig())!);

  const closed = () => decoder.state === 'closed';
  let fed = false;
  const feed = (async () => {
    for await (const packet of sink.packets(start)) {
      if (packet.sequenceNumber > last || failure || closed()) break;
      while ((decoder.decodeQueueSize > 4 || ready.length > 4) && !failure && !closed()) {
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
      if (closed()) return;
      decoder.decode(packet.toEncodedVideoChunk());
    }
    if (!closed()) await decoder.flush();
  })().catch((error) => { failure ??= error; }).finally(() => {
    fed = true;
    wake();
  });

  try {
    for (;;) {
      if (failure) throw failure;
      const frame = ready.shift();
      if (!frame) {
        if (fed) break;
        await new Promise<void>((resolve) => {
          wake = resolve;
          if (ready.length > 0 || fed || failure) resolve();
        });
        continue;
      }
      const time = frame.timestamp / 1e6;
      const end = frame.duration ? time + frame.duration / 1e6 : time + 1e-3;
      if (time >= to || end <= from) frame.close();
      else yield frame;
    }
  } finally {
    if (!closed()) decoder.close();
    await feed;
    ready.forEach((frame) => frame.close());
  }
}
