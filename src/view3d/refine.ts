import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** Frames averaged into a finished picture. */
export const FRAMES = 96;
/** Part of the room light that reaches everywhere, however enclosed. */
const AMBIENT = 0.5;
const SUN = 1.9;
/** Chosen with AMBIENT so that open, level stone is as bright refined as it is live. */
const SKY = 3.2;
/** Half the width of the sun as a share of its distance; wider gives softer shadows. */
const SUN_SIZE = 0.07;

/** Everything shared by the live view and saved pictures. */
export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  /** Lights the scene from one direction of the sky per frame. Must be added to the scene after the sun. */
  sky: THREE.DirectionalLight;
  ambient: { value: number };
}

const keep = '#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )\n\t\tdirectionalLightShadow';
const direct = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

/** Lets a material dim the room light while the sky replaces it, and keeps the sky from showing up as glints. */
export function lit<M extends THREE.MeshStandardMaterial>(material: M, ambient: { value: number }): M {
  const at = THREE.ShaderChunk.lights_fragment_begin.indexOf(keep);
  const call = THREE.ShaderChunk.lights_fragment_begin.indexOf(direct, at);
  const diffuse = 'irradiance += getIBLIrradiance( geometryNormal );';
  if (at < 0 || call < 0 || !THREE.ShaderChunk.lights_fragment_maps.includes(diffuse)) throw new Error('Three.js changed its lighting code.');
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const begin = `${chunk.slice(0, call)}
		#if UNROLLED_LOOP_INDEX == 1
		skyGlint = reflectedLight.directSpecular;
		#ifdef USE_CLEARCOAT
		skyCoat = clearcoatSpecularDirect;
		#endif
		#endif
		${direct}
		#if UNROLLED_LOOP_INDEX == 1
		reflectedLight.directSpecular = skyGlint;
		#ifdef USE_CLEARCOAT
		clearcoatSpecularDirect = skyCoat;
		#endif
		#endif${chunk.slice(call + direct.length)}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.ambientShare = ambient;
    shader.fragmentShader = `uniform float ambientShare;\n${shader.fragmentShader}`
      .replace('#include <lights_fragment_begin>', `vec3 skyGlint;\nvec3 skyCoat;\n${begin}`)
      .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace(diffuse, `${diffuse} irradiance *= ambientShare;`));
  };
  material.customProgramCacheKey = () => 'lit';
  return material;
}

const VERTEX = 'varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

const part = (n: number) => n - Math.floor(n);
function halton(i: number, base: number): number {
  let f = 1;
  let r = 0;
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    f /= base;
    r += f * (n % base);
  }
  return r;
}

/** Averages frames that each have their own light and sub-pixel offset. */
export class Refiner {
  count = 0;
  private fence: WebGLSync | null = null;
  private readonly live: THREE.WebGLRenderTarget;
  private readonly frame: THREE.WebGLRenderTarget;
  private sum: THREE.WebGLRenderTarget;
  private next: THREE.WebGLRenderTarget;
  private readonly add = new THREE.ShaderMaterial({
    uniforms: { sum: { value: null }, frame: { value: null }, share: { value: 1 } }, depthTest: false, depthWrite: false,
    vertexShader: VERTEX,
    fragmentShader: `uniform sampler2D sum; uniform sampler2D frame; uniform float share; varying vec2 at;
      void main() { gl_FragColor = mix( texture2D( sum, at ), min( texture2D( frame, at ), 40.0 ), share ); }`,
  });
  private readonly show = new THREE.ShaderMaterial({
    uniforms: { live: { value: null }, sum: { value: null }, share: { value: 0 } }, depthTest: false, depthWrite: false,
    vertexShader: VERTEX,
    fragmentShader: `uniform sampler2D live; uniform sampler2D sum; uniform float share; varying vec2 at;
      void main() {
        gl_FragColor = vec4( mix( texture2D( live, at ).rgb, texture2D( sum, at ).rgb, share ), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 255.0;
      }`,
  });
  private readonly quad = new FullScreenQuad();

  constructor(private readonly s: Stage, width = 1, height = 1, smooth = true) {
    const exact = s.renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType;
    const plain = { type: exact, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } as const;
    this.live = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: smooth ? 4 : 0 });
    this.frame = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType });
    this.sum = new THREE.WebGLRenderTarget(width, height, plain);
    this.next = new THREE.WebGLRenderTarget(width, height, plain);
  }

  private get targets() {
    return [this.live, this.frame, this.sum, this.next];
  }

  resize(width: number, height: number): void {
    this.targets.forEach((t) => t.setSize(width, height));
    this.count = 0;
  }

  /** One ordinary frame, for while things move. */
  renderLive(): void {
    const { renderer, scene, camera, sky, ambient } = this.s;
    this.count = 0;
    ambient.value = 1;
    sky.intensity = 0;
    sky.shadow.autoUpdate = false;
    camera.clearViewOffset();
    renderer.setRenderTarget(this.live);
    renderer.render(scene, camera);
    this.present(0);
  }

  addFrame(): void {
    const { renderer, scene, camera, sun, sky, ambient } = this.s;
    const i = ++this.count;
    const { width, height } = this.frame;
    const middle = sun.target.position;
    const home = sun.position.clone();
    const reach = home.distanceTo(middle);

    // spread evenly over the sky and over the face of the sun
    const turn = 2 * Math.PI * part(i * 0.7548776662466927);
    // more of it from low down, which is what lights cabinets and walls
    const up = 0.06 + 0.94 * part(i * 0.5698402909980532) ** 1.4;
    const flat = Math.sqrt(1 - up * up);
    sky.position.set(flat * Math.cos(turn), up, flat * Math.sin(turn)).multiplyScalar(reach).add(middle);
    const a = 2 * Math.PI * halton(i, 5);
    const r = Math.sqrt(halton(i, 7)) * SUN_SIZE * reach;
    const toSun = home.clone().sub(middle).normalize();
    const u = new THREE.Vector3(0, 1, 0).cross(toSun).normalize();
    sun.position.addScaledVector(u, r * Math.cos(a)).addScaledVector(toSun.cross(u), r * Math.sin(a));

    ambient.value = AMBIENT;
    sky.intensity = SKY;
    sky.shadow.autoUpdate = true;
    camera.setViewOffset(width, height, halton(i, 2) - 0.5, halton(i, 3) - 0.5, width, height);
    renderer.setRenderTarget(this.frame);
    renderer.render(scene, camera);
    camera.clearViewOffset();
    sun.position.copy(home);

    this.add.uniforms.sum!.value = this.sum.texture;
    this.add.uniforms.frame!.value = this.frame.texture;
    this.add.uniforms.share!.value = 1 / i;
    this.quad.material = this.add;
    renderer.setRenderTarget(this.next);
    this.quad.render(renderer);
    [this.sum, this.next] = [this.next, this.sum];
    this.sent();
  }

  /** 0 shows the live frame, 1 the average. */
  present(share: number): void {
    this.show.uniforms.live!.value = this.live.texture;
    this.show.uniforms.sum!.value = this.sum.texture;
    this.show.uniforms.share!.value = share;
    this.quad.material = this.show;
    this.s.renderer.setRenderTarget(null);
    this.quad.render(this.s.renderer);
    this.sent();
  }

  /** Whether the graphics card is still drawing what it was last given. Sending it more would only make a queue. */
  busy(): boolean {
    if (!this.fence) return false;
    const gl = this.s.renderer.getContext() as WebGL2RenderingContext;
    if (gl.getSyncParameter(this.fence, gl.SYNC_STATUS) === gl.UNSIGNALED) return true;
    gl.deleteSync(this.fence);
    this.fence = null;
    return false;
  }

  async finished(): Promise<void> {
    while (this.busy()) await new Promise((done) => setTimeout(done, 2));
  }

  private sent(): void {
    const gl = this.s.renderer.getContext() as WebGL2RenderingContext;
    if (this.fence) gl.deleteSync(this.fence);
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
  }

  dispose(): void {
    this.targets.forEach((t) => t.dispose());
    this.add.dispose();
    this.show.dispose();
    this.quad.dispose();
  }
}

/** Whether 3D is drawn by the processor because there is no usable graphics card, which is many times slower. */
export function drawnByProcessor(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info !== null && /swiftshader|llvmpipe|basic render/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
}

export const sunLight = () => new THREE.DirectionalLight('#fff6ea', SUN);
export const skyLight = () => new THREE.DirectionalLight('#eef4ff', 0);
