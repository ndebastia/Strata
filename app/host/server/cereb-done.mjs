// Cereb (patch 0160): what the gateway did with a turn travels inside the turn's last frame. The page stops listening at `done`
// (the 0.2.45 store), so a frame written after it was never read: no memories under the answer, no decisions for a thumb.

const says = read => !!read && (read.memories?.length || read.decisions?.length || read.folded || read.context || read.settings);

/**
 * Wraps a frame writer: a `done` frame waits for `read()` (the gateway's reading of the turn, which never throws nor lasts) and
 * leaves with it under `cereb`; a cancelled one leaves as it is, at once. Frames written while a `done` waits keep their order.
 * `settled()` resolves when everything written has left: the route awaits it before it ends the response.
 */
export function withTurnReading(emit, read) {
  let tail = null;
  const after = work => { tail = (tail ?? Promise.resolve()).then(work); };
  return {
    write(frame) {
      if (frame?.type === 'done' && !frame.cancelled) after(async () => {
        let cereb = null;
        try { cereb = await read(); } catch { cereb = null; }
        emit(says(cereb) ? { ...frame, cereb } : frame);
      });
      else if (tail) after(() => emit(frame));
      else emit(frame);
    },
    settled: () => tail ?? Promise.resolve(),
  };
}
