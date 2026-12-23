import { useEffect, useRef, useState } from 'react';
import type { Design } from '../model/design';
import { commitTyping, select, tell } from '../ui/store';
import { LOOKS, Scene3D, type Look } from './scene';

export function View3D({ design, topId, side, fit }: { design: Design; topId: number | null; side: number | null; fit: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<Scene3D | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let made: Scene3D;
    try {
      made = new Scene3D(box.current!, select);
    } catch {
      setFailed(true);
      return;
    }
    let framed = false;
    const watch = new ResizeObserver(([e]) => {
      const { width, height } = e!.contentRect;
      if (width < 1 || height < 1) return;
      made.resize(Math.floor(width), Math.floor(height));
      if (!framed) made.lookFrom();
      framed = true;
    });
    watch.observe(box.current!);
    setScene(made);
    return () => {
      watch.disconnect();
      made.dispose();
    };
  }, []);

  useEffect(() => scene?.update(design, topId, side), [scene, design, topId, side]);
  useEffect(() => scene?.lookFrom(), [scene, fit]);

  const save = async () => {
    try {
      const r = await window.desktop.savePicture(await scene!.picture());
      if (r.status === 'failed') tell(`The picture was not saved. ${r.message}`);
    } catch {
      tell('The picture could not be made.');
    }
  };

  if (failed) return <div className="empty"><strong>3D is not available on this computer</strong>Updating the graphics driver usually fixes this. The plan still works.</div>;
  return (
    <div className="three" onPointerDownCapture={commitTyping}>
      <div className="canvas" ref={box} role="img" aria-label="3D view" />
      <div className="looks" role="group" aria-label="Look from">
        {(Object.keys(LOOKS) as Look[]).map((l) => <button key={l} type="button" onClick={() => scene?.lookFrom(l)}>{LOOKS[l].name}</button>)}
        <button type="button" disabled={design.tops.length === 0} onClick={() => void save()}>Save picture</button>
      </div>
    </div>
  );
}
