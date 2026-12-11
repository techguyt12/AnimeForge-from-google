import { CameraState, CANVAS_WIDTH, EasingMode, RigPose, StrokePoint, StudioStroke } from "./constants";

export function applyEasing(t: number, mode: EasingMode = "ease-in-out"): number {
  const x = Math.max(0, Math.min(1, t));
  switch (mode) {
    case "linear":
      return x;
    case "ease-in":
      return x * x;
    case "ease-out":
      return 1 - (1 - x) * (1 - x);
    case "bounce": {
      if (x < 1 / 2.75) return 7.5625 * x * x;
      if (x < 2 / 2.75) {
        const y = x - 1.5 / 2.75;
        return 7.5625 * y * y + 0.75;
      }
      if (x < 2.5 / 2.75) {
        const y = x - 2.25 / 2.75;
        return 7.5625 * y * y + 0.9375;
      }
      const y = x - 2.625 / 2.75;
      return 7.5625 * y * y + 0.984375;
    }
    case "ease-in-out":
    default:
      return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  }
}

export function interpolateCameraAt(
  frames: Array<{ camera?: CameraState }>,
  frameIndex: number
): CameraState {
  const fallback: CameraState = { x: 0, y: 0, zoom: 1, rotationDeg: 0, easing: "ease-in-out" };
  if (!frames.length) return fallback;
  const clamped = Math.max(0, Math.min(frames.length - 1, frameIndex));
  const exact = frames[clamped]?.camera;
  if (exact && exact.keyframe) {
    return {
      keyframe: true,
      x: exact.x ?? 0,
      y: exact.y ?? 0,
      zoom: exact.zoom ?? 1,
      rotationDeg: exact.rotationDeg ?? 0,
      easing: exact.easing ?? "ease-in-out",
    };
  }

  let prevIdx = -1;
  let nextIdx = -1;
  for (let i = clamped; i >= 0; i--) {
    if (frames[i]?.camera?.keyframe) {
      prevIdx = i;
      break;
    }
  }
  for (let i = clamped; i < frames.length; i++) {
    if (frames[i]?.camera?.keyframe) {
      nextIdx = i;
      break;
    }
  }

  if (prevIdx < 0 && nextIdx < 0) return fallback;
  if (prevIdx >= 0 && nextIdx < 0) {
    const c = frames[prevIdx].camera!;
    return { x: c.x ?? 0, y: c.y ?? 0, zoom: c.zoom ?? 1, rotationDeg: c.rotationDeg ?? 0 };
  }
  if (prevIdx < 0 && nextIdx >= 0) {
    const c = frames[nextIdx].camera!;
    return { x: c.x ?? 0, y: c.y ?? 0, zoom: c.zoom ?? 1, rotationDeg: c.rotationDeg ?? 0 };
  }

  const a = frames[prevIdx].camera!;
  const b = frames[nextIdx].camera!;
  const span = Math.max(1, nextIdx - prevIdx);
  const t = applyEasing((clamped - prevIdx) / span, b.easing || "ease-in-out");
  return {
    x: (a.x ?? 0) + ((b.x ?? 0) - (a.x ?? 0)) * t,
    y: (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * t,
    zoom: (a.zoom ?? 1) + ((b.zoom ?? 1) - (a.zoom ?? 1)) * t,
    rotationDeg: (a.rotationDeg ?? 0) + ((b.rotationDeg ?? 0) - (a.rotationDeg ?? 0)) * t,
  };
}

export function createDefaultRigPose(cx = CANVAS_WIDTH / 2, cy = 320): RigPose {
  return {
    enabled: true,
    hipX: cx,
    hipY: cy,
    leanDeg: 0,
    headTiltDeg: 0,
    lHandX: cx - 54,
    lHandY: cy - 32,
    rHandX: cx + 54,
    rHandY: cy - 32,
    lFootX: cx - 32,
    lFootY: cy + 124,
    rFootX: cx + 32,
    rFootY: cy + 124,
    color: "#202832",
    springEnabled: true,
  };
}

export function computeMirroredRigPose(rig: RigPose, axisX = CANVAS_WIDTH / 2): RigPose {
  const mirrorX = (x: number) => 2 * axisX - x;
  return {
    ...rig,
    hipX: mirrorX(rig.hipX),
    leanDeg: -(rig.leanDeg || 0),
    headTiltDeg: -(rig.headTiltDeg || 0),
    lHandX: mirrorX(rig.rHandX),
    lHandY: rig.rHandY,
    rHandX: mirrorX(rig.lHandX),
    rHandY: rig.lHandY,
    lFootX: mirrorX(rig.rFootX),
    lFootY: rig.rFootY,
    rFootX: mirrorX(rig.lFootX),
    rFootY: rig.lFootY,
  };
}

export interface TwoBoneIKSolution {
  midX: number;
  midY: number;
  endX: number;
  endY: number;
}

export function solveTwoBoneIK(
  rootX: number,
  rootY: number,
  targetX: number,
  targetY: number,
  len1: number,
  len2: number,
  bendSign: 1 | -1 = 1
): TwoBoneIKSolution {
  const dx = targetX - rootX;
  const dy = targetY - rootY;
  const rawDist = Math.hypot(dx, dy);
  const minDist = Math.max(2, Math.abs(len1 - len2) + 1);
  const maxDist = Math.max(minDist, len1 + len2 - 0.5);
  const dist = Math.max(minDist, Math.min(maxDist, rawDist));

  const baseAngle = rawDist > 1e-6 ? Math.atan2(dy, dx) : Math.PI / 2;
  const cosA = Math.max(
    -1,
    Math.min(1, (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist))
  );
  const angleOffset = Math.acos(cosA) * bendSign;
  const jointAngle = baseAngle + angleOffset;

  const midX = rootX + Math.cos(jointAngle) * len1;
  const midY = rootY + Math.sin(jointAngle) * len1;
  const endX = rootX + Math.cos(baseAngle) * dist;
  const endY = rootY + Math.sin(baseAngle) * dist;

  return { midX, midY, endX, endY };
}

export function interpolateRigAt(a: RigPose, b: RigPose, tRaw: number, easing: EasingMode = "ease-in-out"): RigPose {
  const t = applyEasing(tRaw, easing);
  const lerp = (u: number, v: number) => u + (v - u) * t;
  return {
    enabled: a.enabled || b.enabled,
    hipX: lerp(a.hipX, b.hipX),
    hipY: lerp(a.hipY, b.hipY),
    leanDeg: lerp(a.leanDeg, b.leanDeg),
    headTiltDeg: lerp(a.headTiltDeg, b.headTiltDeg),
    lHandX: lerp(a.lHandX, b.lHandX),
    lHandY: lerp(a.lHandY, b.lHandY),
    rHandX: lerp(a.rHandX, b.rHandX),
    rHandY: lerp(a.rHandY, b.rHandY),
    lFootX: lerp(a.lFootX, b.lFootX),
    lFootY: lerp(a.lFootY, b.lFootY),
    rFootX: lerp(a.rFootX, b.rFootX),
    rFootY: lerp(a.rFootY, b.rFootY),
    color: a.color || b.color || "#202832",
    springEnabled: a.springEnabled ?? b.springEnabled ?? true,
  };
}

export function stepSpringChain(
  anchorX: number,
  anchorY: number,
  prevVelocityX: number,
  count = 5,
  segmentLen = 14
): StrokePoint[] {
  const points: StrokePoint[] = [{ x: anchorX, y: anchorY, pressure: 0.6 }];
  let x = anchorX;
  let y = anchorY;
  for (let i = 1; i < count; i++) {
    const drag = -prevVelocityX * (0.28 + i * 0.14);
    const wave = Math.sin(i * 0.8 + prevVelocityX * 0.08) * 3.5;
    x += Math.max(-segmentLen * 0.9, Math.min(segmentLen * 0.9, drag + wave));
    y += Math.sqrt(Math.max(9, segmentLen * segmentLen - Math.min(segmentLen * 0.8, Math.abs(drag)) ** 2)) * 0.72;
    points.push({ x, y, pressure: Math.max(0.25, 0.6 - i * 0.08) });
  }
  return points;
}

export function resamplePoints(points: StrokePoint[], targetCount: number): StrokePoint[] {
  if (!points.length || targetCount <= 0) return [];
  if (points.length === 1 || targetCount === 1) {
    return Array.from({ length: targetCount }, () => ({ ...points[0] }));
  }

  const cumulative: number[] = [0];
  let totalLen = 0;
  for (let i = 1; i < points.length; i++) {
    totalLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    cumulative.push(totalLen);
  }

  if (totalLen < 1e-6) {
    return Array.from({ length: targetCount }, () => ({ ...points[0] }));
  }

  const result: StrokePoint[] = [];
  for (let s = 0; s < targetCount; s++) {
    const targetDist = (s / (targetCount - 1)) * totalLen;
    let segIdx = 0;
    while (segIdx < cumulative.length - 2 && cumulative[segIdx + 1] < targetDist) {
      segIdx++;
    }
    const segStart = cumulative[segIdx];
    const segEnd = cumulative[segIdx + 1];
    const span = Math.max(1e-6, segEnd - segStart);
    const localT = Math.max(0, Math.min(1, (targetDist - segStart) / span));
    const a = points[segIdx];
    const b = points[segIdx + 1];
    result.push({
      x: a.x + (b.x - a.x) * localT,
      y: a.y + (b.y - a.y) * localT,
      pressure: (a.pressure ?? 0.5) + ((b.pressure ?? 0.5) - (a.pressure ?? 0.5)) * localT,
    });
  }
  return result;
}

function parseHexColor(hex: string | undefined): [number, number, number] {
  const clean = (hex || "#202832").replace("#", "");
  if (clean.length !== 6) return [32, 40, 50];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function lerpColorHex(aHex: string | undefined, bHex: string | undefined, t: number): string {
  const [r1, g1, b1] = parseHexColor(aHex);
  const [r2, g2, b2] = parseHexColor(bHex);
  const mix = (u: number, v: number) =>
    Math.max(0, Math.min(255, Math.round(u + (v - u) * t)))
      .toString(16)
      .padStart(2, "0");
  return `#${mix(r1, r2)}${mix(g1, g2)}${mix(b1, b2)}`;
}

export function tweenStrokes(
  strokesA: StudioStroke[],
  strokesB: StudioStroke[],
  tRaw: number,
  easing: EasingMode = "ease-in-out"
): StudioStroke[] {
  const t = applyEasing(tRaw, easing);
  const count = Math.min(strokesA.length, strokesB.length);
  const result: StudioStroke[] = [];
  for (let i = 0; i < count; i++) {
    const a = strokesA[i];
    const b = strokesB[i];
    if (a.tool === "fill" || b.tool === "fill") continue;
    const sampleCount = Math.max(2, Math.min(64, Math.max(a.points.length, b.points.length)));
    const ptsA = resamplePoints(a.points, sampleCount);
    const ptsB = resamplePoints(b.points, sampleCount);
    const points: StrokePoint[] = ptsA.map((pa, idx) => {
      const pb = ptsB[idx];
      return {
        x: pa.x + (pb.x - pa.x) * t,
        y: pa.y + (pb.y - pa.y) * t,
        pressure: (pa.pressure ?? 0.5) + ((pb.pressure ?? 0.5) - (pa.pressure ?? 0.5)) * t,
      };
    });
    result.push({
      ...a,
      tool: t < 0.5 ? a.tool : b.tool,
      color: lerpColorHex(a.color, b.color, t),
      size: (a.size ?? 5) + ((b.size ?? 5) - (a.size ?? 5)) * t,
      opacity: (a.opacity ?? 1) + ((b.opacity ?? 1) - (a.opacity ?? 1)) * t,
      filled: Boolean(a.filled && b.filled),
      fillColor: a.fillColor && b.fillColor ? lerpColorHex(a.fillColor, b.fillColor, t) : a.fillColor,
      points,
    });
  }
  return result;
}
