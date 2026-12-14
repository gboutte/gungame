// Gives a character with its own skeleton (Bastien, Théophile: humanoid rig, Unity-like bone names, no usable clip)
// the animation clips of the Quaternius kit, so every outfit moves with the same set.
// Done once per scene when the model is loaded (this file is a separate chunk); the new clips are added to
// the model's asset container, so each player's copy gets them like clips read from the file.
//
// Babylon's own AnimatorAvatar.retargetAnimationGroup was not usable here: it converts each key in the
// bone's parent frame and expects both skeletons to rest in the same pose with matching parents. The kit's
// rig is an IK rig (feet are children of the root, leg bones rest bent inside straight-looking legs, the
// right forearm rests raised) and its proportions are a cartoon's. So the clips are resampled in model space:
//   - trunk, head, upper arms, feet: the bone takes the kit bone's model-space rotation, relative to the bind
//     pose of both (the kit's bind pose is its idle stance: upright, arms down, like Bastien's);
//   - forearms (`dir`): same, but relative to Bastien's bind pose turned to point like the kit's forearm at
//     rest, so the forearm always points where the kit's does;
//   - legs: solved again as the kit does (two-bone IK). Each leg points from hip to foot like the kit's and
//     is as stretched as the kit's, where the kit's resting stretch counts as a straight leg; the knee bends
//     towards the kit's knee;
//   - hips: follow the kit's sideways and forwards, scaled to the leg length; their height puts the lowest
//     foot as far from the ground as the kit's lowest foot (less, in fact: the kit hops a lot when it runs).
import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

/** Kit bone, Bastien bone, `dir`: see above. */
const BONES: [kit: string, own: string, dir?: "dir"][] = [
  ["Hips", "Hips"], ["Abdomen", "Spine"], ["Torso", "Chest"], ["Neck", "Neck"], ["Head", "Head"],
  ["Shoulder.L", "LeftShoulder"], ["UpperArm.L", "LeftUpperArm"], ["LowerArm.L", "LeftLowerArm", "dir"],
  ["Shoulder.R", "RightShoulder"], ["UpperArm.R", "RightUpperArm"], ["LowerArm.R", "RightLowerArm", "dir"],
  ["Foot.L", "LeftFoot"], ["Foot.R", "RightFoot"],
];
/** Kit thigh, shin and foot (the IK target), then Bastien's thigh, shin and foot. */
const LEGS = [
  ["UpperLeg.L", "LowerLeg.L", "Foot.L", "LeftUpperLeg", "LeftLowerLeg", "LeftFoot"],
  ["UpperLeg.R", "LowerLeg.R", "Foot.R", "RightUpperLeg", "RightLowerLeg", "RightFoot"],
];
const REST_STRETCH = 0.985; // hip-to-ankle distance / leg length when the kit stands at rest: nearly straight
const HOP = 0.4; // part of the kit's foot height kept for the lowest foot (hops of the run)
const WALK_SQUAT = 0.48; // the Walk clip is only ever mixed into the crouch (avatar.ts): its legs stay that much bent
const SQUAT = 1.15; // when both of the kit's legs bend (crouch), ours bend that much more: longer trunk, same hitbox
const PELVIS_MIN = 0.13; // m, the hip joints never go lower (a body lying on the ground rests on it, not in it)
// The kit has no hand bone: its fist is the end of the forearm, and the game takes the first finger bone
// as the place of the grip. Bastien's wrist plays that part (the grip then sits in his palm).
const GRIP: [kit: string, own: string] = ["Index1.R", "RightHand"];
// Fingers closed around the grip (the bind pose has open hands). Angles in radians, around the axis that
// crosses the palm; the thumb is left as it is.
const FINGERS = ["Index", "Middle", "Ring", "Little"];
const CURL = [0.95, 1.25, 0.8]; // proximal, intermediate, distal
const STEP = 2; // frames between two keys (clips are at 60 frames per second)

const UP = Vector3.Up(), RIGHT = Vector3.Right();
const localRot = (n: TransformNode) => n.rotationQuaternion ?? Quaternion.FromEulerVector(n.rotation);
const arc = (from: Vector3, to: Vector3) => Quaternion.FromUnitVectorsToRef(from, to, new Quaternion());

interface World { rot: Map<TransformNode, Quaternion>; pos: Map<TransformNode, Vector3> }

/** Model-space rotations and positions of a skeleton's nodes; `rot` / `pos` replace local values. */
function pose(nodes: Set<TransformNode>, rot?: Map<TransformNode, Quaternion>, pos?: Map<TransformNode, Vector3>): World {
  const w: World = { rot: new Map(), pos: new Map() };
  const visit = (n: TransformNode) => {
    if (w.rot.has(n)) return;
    const lr = rot?.get(n) ?? localRot(n), lp = pos?.get(n) ?? n.position;
    const p = n.parent as TransformNode | null;
    if (p && nodes.has(p)) {
      visit(p);
      const pr = w.rot.get(p)!;
      w.rot.set(n, pr.multiply(lr));
      w.pos.set(n, lp.applyRotationQuaternion(pr).addInPlace(w.pos.get(p)!));
    } else { w.rot.set(n, lr.clone()); w.pos.set(n, lp.clone()); }
  };
  nodes.forEach(visit);
  return w;
}

/**
 * Adds the kit's clips (same names) to `own`, retargeted to its skeleton, and renames the bones the game
 * looks for (hand, torso, arms) like the kit's. Returns, for those bones, the rotation that turns the kit
 * bone's frame into this bone's frame: a rotation written for a kit bone `q` is applied as `f⁻¹ q f`.
 */
export function retargetClips(kit: AssetContainer, own: AssetContainer): Map<string, Quaternion> {
  const scene = own.scene;
  const kitNodes = new Set(kit.transformNodes), ownNodes = new Set(own.transformNodes);
  const find = (set: Set<TransformNode>, name: string) => { for (const n of set) if (n.name === name) return n; throw new Error("retarget: no bone " + name); };

  // closed hands, before the bind pose is read
  for (const side of ["Left", "Right"]) for (const f of FINGERS) ["Proximal", "Intermediate", "Distal"].forEach((part, i) => {
    const n = find(ownNodes, side + f + part);
    n.rotationQuaternion = localRot(n).multiply(Quaternion.RotationAxis(Vector3.Forward(), (side === "Left" ? 1 : -1) * CURL[i]));
  });

  const kitRest = pose(kitNodes), ownRest = pose(ownNodes);
  const pairs = BONES.map(([k, o, dir]) => {
    const src = find(kitNodes, k), dst = find(ownNodes, o);
    let ref = ownRest.rot.get(dst)!;
    if (dir) ref = arc(UP.applyRotationQuaternion(ref), UP.applyRotationQuaternion(kitRest.rot.get(src)!)).multiply(ref);
    // model-space rotation of dst = model-space rotation of src × conv
    return { src, dst, kitName: k, conv: Quaternion.Inverse(kitRest.rot.get(src)!).multiply(ref) };
  });
  const convOf = new Map(pairs.map((p) => [p.dst, p]));

  const dist = (w: World, a: TransformNode, b: TransformNode) => Vector3.Distance(w.pos.get(a)!, w.pos.get(b)!);
  const legs = LEGS.map((names) => {
    const [kThigh, kShin, kFoot] = names.slice(0, 3).map((n) => find(kitNodes, n));
    const [thigh, shin, foot] = names.slice(3).map((n) => find(ownNodes, n));
    const kitLen = dist(kitRest, kThigh, kShin) + dist(kitRest, kShin, kFoot);
    return {
      kThigh, kShin, kFoot, thigh, shin, foot,
      kitLen, kitRestStretch: dist(kitRest, kThigh, kFoot) / kitLen,
      upper: dist(ownRest, thigh, shin), lower: dist(ownRest, shin, foot),
      thighRest: ownRest.rot.get(thigh)!, shinRest: ownRest.rot.get(shin)!,
    };
  });
  /** A leg bone's model-space rotation: pointing along `dir`, bending around `hinge` (its local x axis). */
  const aim = (rest: Quaternion, dir: Vector3, hinge: Vector3) => {
    const q = arc(UP.applyRotationQuaternion(rest), dir).multiply(rest);
    const x = RIGHT.applyRotationQuaternion(q);
    const twist = Math.atan2(Vector3.Dot(Vector3.Cross(x, hinge), dir), Vector3.Dot(x, hinge));
    return Quaternion.RotationAxis(dir, twist).multiply(q);
  };

  // hips travel and ground contact
  const ownHips = find(ownNodes, "Hips");
  const kitFeet = legs.map((l) => l.kFoot), ownFeet = legs.map((l) => l.foot);
  const lowest = (w: World, feet: TransformNode[]) => Math.min(w.pos.get(feet[0])!.y, w.pos.get(feet[1])!.y);
  const kitGround = lowest(kitRest, kitFeet), ownGround = lowest(ownRest, ownFeet);
  const pelvis = (w: World, a: TransformNode, b: TransformNode) => w.pos.get(a)!.add(w.pos.get(b)!).scaleInPlace(0.5);
  const kitPelvis = pelvis(kitRest, legs[0].kThigh, legs[1].kThigh), ownPelvis = pelvis(ownRest, legs[0].thigh, legs[1].thigh);
  const ratio = (ownPelvis.y - ownGround) / (kitPelvis.y - kitGround);
  const hipsParentInv = Quaternion.Inverse(ownRest.rot.get(ownHips.parent as TransformNode) ?? Quaternion.Identity());
  const hipsRestInv = Quaternion.Inverse(ownRest.rot.get(ownHips)!), hipsRestPos = ownRest.pos.get(ownHips)!;
  /** A point of the pelvis (model space, at rest) seen from the hips node once the hips are turned by `rot`. */
  const fromHips = (p: Vector3, rot: Quaternion) => p.subtract(hipsRestPos).applyRotationQuaternion(hipsRestInv).applyRotationQuaternion(rot);

  for (const g of kit.animationGroups) {
    const tracks = g.targetedAnimations.filter((ta) => kitNodes.has(ta.target));
    const rotKeys = new Map<TransformNode, { frame: number; value: Quaternion }[]>();
    const hipsKeys: { frame: number; value: Vector3 }[] = [];
    const walk = g.name === "Walk";
    const n = Math.max(1, Math.ceil((g.to - g.from) / STEP));
    for (let i = 0; i <= n; i++) {
      const frame = g.from + ((g.to - g.from) * i) / n;
      // the kit's pose at that frame
      const rot = new Map<TransformNode, Quaternion>(), pos = new Map<TransformNode, Vector3>();
      for (const ta of tracks) {
        const v = ta.animation.evaluate(frame);
        if (ta.animation.targetProperty === "rotationQuaternion") rot.set(ta.target, (v as Quaternion).clone());
        else if (ta.animation.targetProperty === "position") pos.set(ta.target, (v as Vector3).clone());
      }
      const kw = pose(kitNodes, rot, pos);
      // ours: mapped bones take their model-space rotation from the kit, the others follow their parent
      const local = new Map<TransformNode, Quaternion>();
      const world = new Map<TransformNode, Quaternion>();
      const solve = (node: TransformNode): Quaternion => {
        let w = world.get(node);
        if (w) return w;
        const p = node.parent as TransformNode | null;
        const pw = p && ownNodes.has(p) ? solve(p) : null;
        const pair = convOf.get(node);
        if (pair) {
          w = kw.rot.get(pair.src)!.multiply(pair.conv);
          local.set(node, pw ? Quaternion.Inverse(pw).multiply(w) : w);
        } else w = pw ? pw.multiply(localRot(node)) : localRot(node).clone();
        world.set(node, w);
        return w;
      };
      // legs: from each hip, the ankle goes where the kit's foot is seen from its own hip
      const hipsRot = solve(ownHips);
      let low = Infinity; // lowest ankle, from the hips node
      // how bent the kit's straightest leg is: 0 while one leg carries the body (standing, running), more in a crouch
      let bent = 1;
      for (const l of legs) bent = Math.min(bent, 1 - Math.min(1, kw.pos.get(l.kFoot)!.subtract(kw.pos.get(l.kThigh)!).length() / l.kitLen / l.kitRestStretch));
      const squat = walk ? 1 - WALK_SQUAT : 1 - SQUAT * Math.max(0, bent);
      for (const l of legs) {
        const toFoot = kw.pos.get(l.kFoot)!.subtract(kw.pos.get(l.kThigh)!);
        const kitStretch = Math.min(1, toFoot.length() / l.kitLen);
        const along = toFoot.normalizeToNew();
        // the kit's resting stretch is our straight leg; what is left above it is shared out up to full length
        const stretch = kitStretch <= l.kitRestStretch
          ? (kitStretch / l.kitRestStretch) * REST_STRETCH
          : REST_STRETCH + ((kitStretch - l.kitRestStretch) / (1 - l.kitRestStretch)) * (0.999 - REST_STRETCH);
        const d = Math.max(Math.abs(l.upper - l.lower) + 0.01, stretch * squat * (l.upper + l.lower));
        const toKnee = kw.pos.get(l.kShin)!.subtract(kw.pos.get(l.kThigh)!);
        let pole = toKnee.subtract(along.scale(Vector3.Dot(toKnee, along)));
        if (pole.lengthSquared() < 1e-6) pole = Vector3.Forward().subtract(along.scale(along.z));
        pole.normalize();
        const cos = Math.min(1, Math.max(-1, (l.upper * l.upper + d * d - l.lower * l.lower) / (2 * l.upper * d)));
        const thighDir = along.scale(cos).addInPlace(pole.scale(Math.sqrt(1 - cos * cos)));
        const ankle = along.scale(d);
        const shinDir = ankle.subtract(thighDir.scale(l.upper)).normalize();
        const hinge = Vector3.Cross(thighDir, pole.scale(-1)).normalize();
        const tw = aim(l.thighRest, thighDir, hinge), sw = aim(l.shinRest, shinDir, hinge);
        world.set(l.thigh, tw); local.set(l.thigh, Quaternion.Inverse(hipsRot).multiply(tw));
        world.set(l.shin, sw); local.set(l.shin, Quaternion.Inverse(tw).multiply(sw));
        low = Math.min(low, fromHips(ownRest.pos.get(l.thigh)!, hipsRot).y + ankle.y);
      }
      ownNodes.forEach(solve);
      // the pelvis (middle of the hip joints) follows the kit's; the hips node is where that puts it
      const travel = pelvis(kw, legs[0].kThigh, legs[1].kThigh).subtract(kitPelvis).scaleInPlace(ratio);
      const hips = ownPelvis.add(travel).subtractInPlace(fromHips(ownPelvis, hipsRot));
      hips.y = ownGround + (lowest(kw, kitFeet) - kitGround) * ratio * HOP - low;
      hips.y += Math.max(0, PELVIS_MIN - (hips.y + fromHips(ownPelvis, hipsRot).y));
      hipsKeys.push({ frame, value: ownHips.position.add(hips.subtractInPlace(hipsRestPos).applyRotationQuaternion(hipsParentInv)) });
      for (const [node, q] of local) {
        let keys = rotKeys.get(node);
        if (!keys) rotKeys.set(node, (keys = []));
        const prev = keys[keys.length - 1]?.value;
        if (prev && Quaternion.Dot(prev, q) < 0) q.scaleInPlace(-1); // same rotation, no long way round between two keys
        keys.push({ frame, value: q });
      }
    }
    const out = new AnimationGroup(g.name, scene);
    scene.removeAnimationGroup(out); // lives in the container, like the clips read from a file
    const fps = g.targetedAnimations[0]?.animation.framePerSecond ?? 60;
    for (const [node, keys] of rotKeys) {
      const a = new Animation(`${g.name}_${node.name}_r`, "rotationQuaternion", fps, Animation.ANIMATIONTYPE_QUATERNION, Animation.ANIMATIONLOOPMODE_CYCLE);
      a.setKeys(keys);
      out.addTargetedAnimation(a, node);
    }
    const a = new Animation(`${g.name}_hips_p`, "position", fps, Animation.ANIMATIONTYPE_VECTOR3, Animation.ANIMATIONLOOPMODE_CYCLE);
    a.setKeys(hipsKeys);
    out.addTargetedAnimation(a, ownHips);
    own.animationGroups.push(out);
  }

  // same names as the kit for what the game looks up
  const frames = new Map<string, Quaternion>();
  for (const p of pairs) {
    frames.set(p.kitName, p.conv);
    p.dst.name = p.kitName;
  }
  find(ownNodes, GRIP[1]).name = GRIP[0];
  return frames;
}
