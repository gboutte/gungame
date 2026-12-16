// Character models of the kit come cut in one piece per colour (up to 10 for the soldier), some of them rigid
// parts hung on a bone (head, shoulder pads). Each piece is a skinned draw call per player, and again in the
// shadow pass. They are flat colours without a texture: at load, the pieces are welded into two skinned
// meshes, the part that takes the player's colour and the rest, whose colours go into the vertices.
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Material } from "@babylonjs/core/Materials/material";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Skeleton } from "@babylonjs/core/Bones/skeleton";

type Flat = Material & { albedoColor: Color3; albedoTexture: unknown };
const isFlat = (m: Material | null): m is Flat => !!m && "albedoColor" in m && !(m as Flat).albedoTexture;

interface Part { pos: number[]; nrm: number[]; col: number[]; idx: number[]; mi: number[]; mw: number[] }
const part = (): Part => ({ pos: [], nrm: [], col: [], idx: [], mi: [], mw: [] });

/**
 * Welds the pieces of a freshly loaded character in its container. `main`: name of the material that takes
 * the player's colour. Does nothing (and returns false) on a model it does not understand: a texture, no
 * skeleton, more than four bones per vertex, a rigid piece that hangs on no bone.
 */
export function weldCharacter(c: AssetContainer, main: string): boolean {
  const pieces = c.meshes.filter((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0);
  const skinned = pieces.find((m) => m.skeleton);
  const sk = skinned?.skeleton as Skeleton | undefined;
  if (!skinned || !sk || pieces.length < 3) return false;
  const mainMat = pieces.find((m) => m.material?.name === main)?.material;
  if (!mainMat) return false;
  for (const m of pieces) {
    if (!isFlat(m.material) || (m.skeleton && m.skeleton !== sk)) return false;
    if (m.isVerticesDataPresent(VertexBuffer.MatricesIndicesExtraKind) || !m.isVerticesDataPresent(VertexBuffer.NormalKind)) return false;
  }

  // everything is measured in the pose the file comes in
  c.meshes[0].computeWorldMatrix(true);
  for (const n of c.meshes[0].getDescendants(false)) n.computeWorldMatrix(true);
  sk.prepare(true);
  const toDst = Matrix.Invert(skinned.getWorldMatrix());
  const skin = sk.getTransformMatrices(skinned);

  const tinted = part(), rest = part();
  const v = new Vector3(), n = new Vector3(), m4 = new Matrix(), unskin = new Matrix();
  for (const p of pieces) {
    const out = p.material === mainMat ? tinted : rest;
    const pos = p.getVerticesData(VertexBuffer.PositionKind)!, nrm = p.getVerticesData(VertexBuffer.NormalKind)!;
    const idx = p.getIndices()!;
    let mi = p.skeleton ? p.getVerticesData(VertexBuffer.MatricesIndicesKind) : null;
    const mw = p.skeleton ? p.getVerticesData(VertexBuffer.MatricesWeightsKind) : null;
    // into the space of the skinned mesh
    p.getWorldMatrix().multiplyToRef(toDst, m4);
    let bone = -1;
    if (!mi || !mw) {
      // A rigid piece follows the bone it hangs on: one bone at full weight. Its vertices are put where the
      // skinning will find them, i.e. taken back through that bone's matrix in the current pose.
      for (let node = p.parent; node && bone < 0; node = node.parent) bone = sk.bones.findIndex((b) => b.getTransformNode() === node);
      if (bone < 0) return false;
      Matrix.FromArrayToRef(skin, bone * 16, unskin);
      unskin.invert();
      m4.multiplyToRef(unskin, m4);
      mi = null;
    }
    const base = out.pos.length / 3;
    const col = (p.material as Flat).albedoColor;
    const flip = m4.determinant() < 0;
    for (let i = 0; i < pos.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(pos[i], pos[i + 1], pos[i + 2], m4, v);
      Vector3.TransformNormalFromFloatsToRef(nrm[i], nrm[i + 1], nrm[i + 2], m4, n);
      n.normalize();
      out.pos.push(v.x, v.y, v.z);
      out.nrm.push(n.x, n.y, n.z);
      out.col.push(col.r, col.g, col.b, 1);
      const k = (i / 3) * 4;
      if (mi && mw) { out.mi.push(mi[k], mi[k + 1], mi[k + 2], mi[k + 3]); out.mw.push(mw[k], mw[k + 1], mw[k + 2], mw[k + 3]); }
      else { out.mi.push(bone, 0, 0, 0); out.mw.push(1, 0, 0, 0); }
    }
    for (let i = 0; i < idx.length; i += 3) {
      if (flip) out.idx.push(base + idx[i], base + idx[i + 2], base + idx[i + 1]);
      else out.idx.push(base + idx[i], base + idx[i + 1], base + idx[i + 2]);
    }
  }
  if (!tinted.idx.length || !rest.idx.length) return false;

  const scene = skinned.getScene();
  const make = (name: string, p: Part, material: Material, colours: boolean) => {
    const mesh = new Mesh(name, scene);
    scene.removeMesh(mesh); // it lives in the container, like the pieces it replaces
    const vd = new VertexData();
    vd.positions = p.pos; vd.normals = p.nrm; vd.indices = p.idx;
    vd.matricesIndices = p.mi; vd.matricesWeights = p.mw;
    if (colours) vd.colors = p.col;
    vd.applyToMesh(mesh);
    mesh.skeleton = sk;
    mesh.numBoneInfluencers = skinned.numBoneInfluencers;
    mesh.parent = skinned.parent;
    mesh.position.copyFrom(skinned.position);
    mesh.scaling.copyFrom(skinned.scaling);
    if (skinned.rotationQuaternion) mesh.rotationQuaternion = skinned.rotationQuaternion.clone(); else mesh.rotation.copyFrom(skinned.rotation);
    mesh.alwaysSelectAsActiveMesh = skinned.alwaysSelectAsActiveMesh;
    mesh.sideOrientation = skinned.sideOrientation; // the loader's, for a right-handed file: it decides which side is lit
    mesh.material = material;
    mesh.useVertexColors = colours;
    c.meshes.push(mesh);
    return mesh;
  };
  // the rest: one material, white, the colours of the pieces are in the vertices
  const restMat = pieces.find((m) => m.material !== mainMat)!.material!.clone(main + "_rest") as Flat;
  restMat.albedoColor.set(1, 1, 1);
  c.materials.push(restMat);
  make(main + "_tinted", tinted, mainMat, false);
  make(main + "_restMesh", rest, restMat, true);

  for (const p of pieces) {
    const i = c.meshes.indexOf(p);
    if (i >= 0) c.meshes.splice(i, 1);
    p.dispose(true, false); // alone: neither what hangs under it nor its material
  }
  return true;
}
