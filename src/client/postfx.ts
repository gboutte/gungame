// Light post-process (DA): antialiasing kept, gentle contrast and saturation with warm highlights and
// cool shadows, soft vignette.
import type { Engine } from "@babylonjs/core/Engines/engine";
import type { Scene } from "@babylonjs/core/scene";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { ColorCurves } from "@babylonjs/core/Materials/colorCurves";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { Color4 } from "@babylonjs/core/Maths/math.color";

export function createPostFx(engine: Engine, scene: Scene, camera: Camera): DefaultRenderingPipeline | null {
  const p = new DefaultRenderingPipeline("post", false, scene, [camera]);
  if (!p.isSupported) { p.dispose(); return null; }
  // the pipeline renders off-screen, so the canvas MSAA no longer applies: redo it here
  const webgl2 = engine.webGLVersion >= 2;
  p.samples = webgl2 ? 4 : 1;
  p.fxaaEnabled = !webgl2;

  p.imageProcessingEnabled = true;
  const ip = p.imageProcessing;
  ip.contrast = 1.12;
  ip.exposure = 1.0;
  ip.colorCurvesEnabled = true;
  const curves = new ColorCurves();
  curves.globalSaturation = 14;
  curves.highlightsHue = 40; curves.highlightsDensity = 12; curves.highlightsSaturation = 10;
  curves.shadowsHue = 220; curves.shadowsDensity = 10; curves.shadowsSaturation = 8;
  ip.colorCurves = curves;
  ip.vignetteEnabled = true;
  ip.vignetteWeight = 1.6;
  ip.vignetteStretch = 0.4;
  ip.vignetteColor = new Color4(0.05, 0.04, 0.06, 0);
  ip.vignetteBlendMode = ImageProcessingConfiguration.VIGNETTEMODE_MULTIPLY;

  // No bloom: in LDR the light walls reach full white and bloomed into big halos; the additive
  // muzzle flash is bright enough on its own.
  p.bloomEnabled = false;
  return p;
}
