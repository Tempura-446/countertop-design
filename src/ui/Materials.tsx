import { useRef } from 'react';
import { INCH } from '../geometry/units';
import type { Design, Top } from '../model/design';
import { STONES } from '../view3d/stone';
import { photoUrl, swatchUrl } from '../view3d/textures';
import { Choice } from './Choice';
import { LengthField } from './LengthField';
import { readPhoto } from './photo';
import { run, runOrTell, tell } from './store';

const START_WIDTH = 126 * INCH;

export function Materials({ design, top }: { design: Design; top: Top }) {
  const input = useRef<HTMLInputElement>(null);
  const photo = design.materials.find((m) => m.key === top.material);
  const use = (material: string) => runOrTell({ type: 'setTop', id: top.id, change: { material } });

  const add = async (file: File) => {
    const p = await readPhoto(file);
    if (!p) return tell(`${file.name} could not be read as a picture. Try a JPG or PNG.`);
    // the next id is taken before adding, so the new photo can be put on this top
    const key = `photo-${nextId.current}`;
    const error = run({
      type: 'addMaterial', name: file.name.replace(/\.[^.]*$/, ''), width: START_WIDTH, height: Math.round(START_WIDTH * p.ratio), photo: p.bytes,
    });
    if (error) tell(error);
    else use(key);
  };
  const nextId = useRef(design.nextId);
  nextId.current = design.nextId;

  return (
    <section>
      <h2>Material</h2>
      <div className="swatches" role="group" aria-label="Material">
        {Object.entries(STONES).map(([key, s]) => (
          <button key={key} type="button" title={s.name} aria-label={s.name} aria-pressed={top.material === key} onClick={() => use(key)}>
            <img src={swatchUrl(key)} alt="" />
          </button>
        ))}
        {design.materials.map((m) => (
          <button key={m.key} type="button" title={m.name} aria-label={m.name} aria-pressed={top.material === m.key} onClick={() => use(m.key)}>
            <img src={photoUrl(m.photo)} alt="" />
          </button>
        ))}
      </div>
      <p className="chosen">{photo?.name ?? STONES[top.material]?.name}</p>
      {photo && (
        <LengthField
          key={photo.key} label="Photo shows a width of" value={photo.width} unit={design.unit}
          onCommit={(width) => run({ type: 'setMaterial', key: photo.key, width })}
        />
      )}
      <Choice label="Finish" value={top.finish} options={[['polished', 'Polished'], ['honed', 'Honed']]} onChange={(finish) => runOrTell({ type: 'setTop', id: top.id, change: { finish } })} />
      <Choice label="Pattern" value={top.grain} options={[[0, 'Pattern along'], [90, 'Pattern across']]} onChange={(grain) => runOrTell({ type: 'setTop', id: top.id, change: { grain } })} />
      <div className="actions">
        <button type="button" onClick={() => input.current!.click()}>Add a photo…</button>
        {design.tops.length > 1 && <button type="button" onClick={() => runOrTell({ type: 'materialToAll', id: top.id })}>Use on every top</button>}
      </div>
      <input
        ref={input} type="file" accept="image/*" hidden aria-label="Photo file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void add(file);
        }}
      />
    </section>
  );
}
