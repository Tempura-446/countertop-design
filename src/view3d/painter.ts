import { paintFloor, paintStone } from './stone';

/** Paints away from the window, so the program never stops to wait for a stone. */
self.onmessage = (e: MessageEvent<{ id: string; width: number }>) => {
  const { id, width } = e.data;
  const px = id === 'floor' ? paintFloor(width) : paintStone(id, width, width / 2);
  self.postMessage({ id, width, px }, { transfer: [px.buffer] });
};
