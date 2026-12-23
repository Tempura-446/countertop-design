import { useEffect, useRef, useState } from 'react';
import type { Design } from '../model/design';
import { commitTyping, select, tell } from '../ui/store';
import { LOOKS, Scene3D, type Look } from './scene';

export function View3D({ design, topId, side, item, fit }: { design: Design; topId: number | null; side: number | null; item: number | null; fit: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<Scene3D | null>(null);
  const [failed, setFailed] = useState(false);
  const [walls, setWalls] = useState(true);
  const [saving, setSaving] = useState(false);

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

  useEffect(() => scene?.update(design, topId, side, item), [scene, design, topId, side, item]);
  useEffect(() => scene?.setWalls(walls), [scene, walls]);
  useEffect(() => scene?.lookFrom(), [scene, fit]);

  const save = async () => {
    setSaving(true);
    try {
      const r = await window.desktop.savePicture(await scene!.picture());
      if (r.status === 'failed') tell(`The picture was not saved. ${r.message}`);
    } catch {
      tell('The picture could not be made.');
    }
    setSaving(false);
  };

  if (failed) return <div className="empty"><strong>3D is not available on this computer</strong>Updating the graphics driver usually fixes this. The plan still works.</div>;
  return (
    <div className="three" onPointerDownCapture={commitTyping}>
      <div className="canvas" ref={box} role="img" aria-label="3D view" />
      <div className="looks" role="group" aria-label="Look from">
        {(Object.keys(LOOKS) as Look[]).map((l) => <button key={l} type="button" onClick={() => scene?.lookFrom(l)}>{LOOKS[l].name}</button>)}
        <button type="button" aria-pressed={walls} onClick={() => setWalls(!walls)}>Walls</button>
        <button type="button" disabled={design.tops.length === 0 || saving} onClick={() => void save()}>{saving ? 'Making picture…' : 'Save picture'}</button>
      </div>
    </div>
  );
}
