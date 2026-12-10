import {
  RigPose,
  VisemeShape,
  solveTwoBoneIK,
  stepSpringChain,
} from "./logic";

export interface RigJointHandle {
  id: "hip" | "lHand" | "rHand" | "lFoot" | "rFoot" | "head";
  x: number;
  y: number;
  label: string;
}

export function computeRigGeometry(
  rig: RigPose,
  prevHipX?: number
) {
  const leanRad = ((rig.leanDeg || 0) * Math.PI) / 180;
  const chestX = rig.hipX + Math.sin(leanRad) * 64;
  const chestY = rig.hipY - Math.cos(leanRad) * 64;
  const headAngle = leanRad + ((rig.headTiltDeg || 0) * Math.PI) / 180;
  const headX = chestX + Math.sin(headAngle) * 32;
  const headY = chestY - Math.cos(headAngle) * 32;

  const lArm = solveTwoBoneIK(chestX - 10, chestY + 8, rig.lHandX, rig.lHandY, 38, 36, 1);
  const rArm = solveTwoBoneIK(chestX + 10, chestY + 8, rig.rHandX, rig.rHandY, 38, 36, -1);
  const lLeg = solveTwoBoneIK(rig.hipX - 10, rig.hipY, rig.lFootX, rig.lFootY, 56, 56, -1);
  const rLeg = solveTwoBoneIK(rig.hipX + 10, rig.hipY, rig.rFootX, rig.rFootY, 56, 56, 1);

  const velX = prevHipX !== undefined ? rig.hipX - prevHipX : 0;
  const scarf = rig.springEnabled
    ? stepSpringChain(chestX, chestY + 4, velX, 5, 13)
    : [];

  const handles: RigJointHandle[] = [
    { id: "hip", x: rig.hipX, y: rig.hipY, label: "Hip" },
    { id: "head", x: headX, y: headY, label: "Head" },
    { id: "lHand", x: lArm.endX, y: lArm.endY, label: "L Hand" },
    { id: "rHand", x: rArm.endX, y: rArm.endY, label: "R Hand" },
    { id: "lFoot", x: lLeg.endX, y: lLeg.endY, label: "L Foot" },
    { id: "rFoot", x: rLeg.endX, y: rLeg.endY, label: "R Foot" },
  ];

  return { chestX, chestY, headX, headY, lArm, rArm, lLeg, rLeg, scarf, handles };
}

export function drawRigPose(
  ctx: CanvasRenderingContext2D,
  rig: RigPose,
  options: {
    showHandles?: boolean;
    activeHandleId?: string | null;
    prevHipX?: number;
    viseme?: VisemeShape;
  } = {}
): void {
  if (!rig || !rig.enabled) return;
  const geom = computeRigGeometry(rig, options.prevHipX);
  const color = rig.color || "#202832";

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Spring-physics trailing scarf/ribbon
  if (geom.scarf.length > 1) {
    ctx.save();
    ctx.strokeStyle = "#e05a6d";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(geom.scarf[0].x, geom.scarf[0].y);
    for (let i = 1; i < geom.scarf.length; i++) {
      ctx.lineTo(geom.scarf[i].x, geom.scarf[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Limbs & Spine (draw subtle light contrast underlay so skeleton stays legible over dark fills)
  const drawLimb = (sx: number, sy: number, mx: number, my: number, ex: number, ey: number) => {
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(mx, my);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  };

  for (const pass of [
    { stroke: "rgba(255, 255, 255, 0.72)", width: 8 },
    { stroke: color, width: 5 },
  ]) {
    ctx.strokeStyle = pass.stroke;
    ctx.lineWidth = pass.width;
    drawLimb(rig.hipX - 10, rig.hipY, geom.lLeg.midX, geom.lLeg.midY, geom.lLeg.endX, geom.lLeg.endY);
    drawLimb(rig.hipX + 10, rig.hipY, geom.rLeg.midX, geom.rLeg.midY, geom.rLeg.endX, geom.rLeg.endY);

    ctx.beginPath();
    ctx.moveTo(rig.hipX, rig.hipY);
    ctx.lineTo(geom.chestX, geom.chestY);
    ctx.lineTo(geom.headX, geom.headY);
    ctx.stroke();

    drawLimb(geom.chestX - 10, geom.chestY + 8, geom.lArm.midX, geom.lArm.midY, geom.lArm.endX, geom.lArm.endY);
    drawLimb(geom.chestX + 10, geom.chestY + 8, geom.rArm.midX, geom.rArm.midY, geom.rArm.endX, geom.rArm.endY);
  }

  // Head circle + optional Lip-Sync mouth viseme
  ctx.beginPath();
  ctx.arc(geom.headX, geom.headY, 16, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.stroke();

  // Eyes
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(geom.headX - 5, geom.headY - 3, 2, 0, Math.PI * 2);
  ctx.arc(geom.headX + 5, geom.headY - 3, 2, 0, Math.PI * 2);
  ctx.fill();

  // Viseme mouth
  const viseme = options.viseme || "rest";
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (viseme === "A") {
    ctx.ellipse(geom.headX, geom.headY + 6, 5, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (viseme === "O") {
    ctx.ellipse(geom.headX, geom.headY + 6, 3.8, 4, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (viseme === "U") {
    ctx.arc(geom.headX, geom.headY + 6, 2.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (viseme === "E" || viseme === "I") {
    ctx.ellipse(geom.headX, geom.headY + 6, 5.5, 2.2, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.moveTo(geom.headX - 4, geom.headY + 6);
    ctx.lineTo(geom.headX + 4, geom.headY + 6);
    ctx.stroke();
  }

  // Interactive IK handles
  if (options.showHandles) {
    for (const h of geom.handles) {
      const active = h.id === options.activeHandleId;
      ctx.beginPath();
      ctx.arc(h.x, h.y, active ? 8 : 6, 0, Math.PI * 2);
      ctx.fillStyle = active ? "#f4b768" : h.id === "hip" ? "#52e2be" : "#3b9ae1";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#0b0f15";
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function hitTestRigHandle(
  rig: RigPose,
  x: number,
  y: number,
  radius = 14
): RigJointHandle["id"] | null {
  if (!rig?.enabled) return null;
  const geom = computeRigGeometry(rig);
  let best: RigJointHandle["id"] | null = null;
  let bestDist = radius;
  for (const h of geom.handles) {
    const d = Math.hypot(h.x - x, h.y - y);
    if (d <= bestDist) {
      bestDist = d;
      best = h.id;
    }
  }
  return best;
}
