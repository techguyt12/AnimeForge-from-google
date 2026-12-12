import { solveTwoBoneIK } from "./animation";
import { RigPose, StudioStroke } from "./constants";
import type { RasterCel } from "./project";

export function fileSafeName(name: string): string {
  return (
    (name || "animeforge-project")
      .replace(/[^a-z0-9-_]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "animeforge-project"
  );
}

const ZIP_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function zipCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = ZIP_CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildFrameSvg(
  frame: {
    layers: Array<{
      visible: boolean;
      opacity: number;
      strokes: StudioStroke[];
      rasterCelId?: string | null;
    }>;
    rig?: RigPose;
  },
  width: number,
  height: number,
  background: string,
  rasterCels: readonly RasterCel[] = [],
  rasterAssetPaths: Readonly<Record<string, string>> = {}
): string {
  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="100%" height="100%" fill="${escapeXml(background || "#ffffff")}"/>`,
  ];

  for (const layer of frame.layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    lines.push(`<g opacity="${layer.opacity.toFixed(2)}">`);
    const cel = layer.rasterCelId
      ? rasterCels.find((candidate) => candidate.id === layer.rasterCelId)
      : undefined;
    const artworkPath = cel ? rasterAssetPaths[cel.assetId] : undefined;
    if (cel && artworkPath) {
      const flipTransforms: string[] = [];
      if (cel.flipX) flipTransforms.push(`translate(${(cel.x * 2 + cel.width).toFixed(2)} 0) scale(-1 1)`);
      if (cel.flipY) flipTransforms.push(`translate(0 ${(cel.y * 2 + cel.height).toFixed(2)}) scale(1 -1)`);
      const transform = flipTransforms.length ? ` transform="${flipTransforms.join(" ")}"` : "";
      lines.push(
        `<image href="${escapeXml(artworkPath)}" x="${cel.x.toFixed(2)}" y="${cel.y.toFixed(2)}" width="${cel.width.toFixed(2)}" height="${cel.height.toFixed(2)}" opacity="${Math.max(0, Math.min(1, cel.opacity)).toFixed(3)}" preserveAspectRatio="none"${transform}/>`
      );
    }
    for (const s of layer.strokes) {
      if (s.tool === "eraser" || s.tool === "fill" || !s.points?.length) continue;
      const strokeColor = escapeXml(s.color || "#202832");
      const sw = s.size || 5;
      const opAttr = s.opacity !== undefined && s.opacity < 0.999 ? ` stroke-opacity="${Math.max(0.05, Math.min(1, s.opacity)).toFixed(2)}"` : "";
      if (s.tool === "text" && s.points.length >= 1 && s.text) {
        const a = s.points[0];
        const fs = Math.max(10, Math.min(180, s.fontSize || 28));
        const ff =
          s.fontFamily === "serif"
            ? "Georgia, serif"
            : s.fontFamily === "mono"
            ? "monospace"
            : "sans-serif";
        const fw = s.fontWeight === "400" ? "400" : "700";
        const textLines = s.text.split("\n");
        const content = textLines
          .map((line, i) =>
            textLines.length === 1
              ? escapeXml(line)
              : `<tspan x="${a.x.toFixed(1)}" dy="${i === 0 ? "0" : (fs * 1.2).toFixed(1)}">${escapeXml(line)}</tspan>`
          )
          .join("");
        lines.push(
          `<text x="${a.x.toFixed(1)}" y="${a.y.toFixed(1)}" fill="${strokeColor}" font-family="${ff}" font-weight="${fw}" font-size="${fs}"${opAttr}>${content}</text>`
        );
      } else if (s.tool === "line" && s.points.length >= 2) {
        const a = s.points[0];
        const b = s.points[s.points.length - 1];
        lines.push(
          `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="${strokeColor}" stroke-width="${sw}"${opAttr} stroke-linecap="round"/>`
        );
      } else if (s.tool === "rectangle" && s.points.length >= 2) {
        const a = s.points[0];
        const b = s.points[s.points.length - 1];
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const rw = Math.abs(b.x - a.x);
        const rh = Math.abs(b.y - a.y);
        const fill = s.filled ? escapeXml(s.fillColor || strokeColor) : "none";
        lines.push(
          `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="${fill}" stroke="${strokeColor}" stroke-width="${sw}"${opAttr} stroke-linejoin="round"/>`
        );
      } else if (s.tool === "ellipse" && s.points.length >= 2) {
        const a = s.points[0];
        const b = s.points[s.points.length - 1];
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        const rx = Math.abs(b.x - a.x) / 2;
        const ry = Math.abs(b.y - a.y) / 2;
        const fill = s.filled ? escapeXml(s.fillColor || strokeColor) : "none";
        lines.push(
          `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${fill}" stroke="${strokeColor}" stroke-width="${sw}"${opAttr}/>`
        );
      } else {
        const d = s.points
          .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(" ");
        lines.push(
          `<path d="${d}" fill="none" stroke="${strokeColor}" stroke-width="${sw}"${opAttr} stroke-linecap="round" stroke-linejoin="round"/>`
        );
      }
    }
    lines.push("</g>");
  }

  if (frame.rig?.enabled) {
    const rig = frame.rig;
    const leanRad = ((rig.leanDeg || 0) * Math.PI) / 180;
    const chestX = rig.hipX + Math.sin(leanRad) * 64;
    const chestY = rig.hipY - Math.cos(leanRad) * 64;
    const headX = chestX + Math.sin(leanRad + ((rig.headTiltDeg || 0) * Math.PI) / 180) * 32;
    const headY = chestY - Math.cos(leanRad + ((rig.headTiltDeg || 0) * Math.PI) / 180) * 32;
    const lArm = solveTwoBoneIK(chestX - 10, chestY + 8, rig.lHandX, rig.lHandY, 38, 36, 1);
    const rArm = solveTwoBoneIK(chestX + 10, chestY + 8, rig.rHandX, rig.rHandY, 38, 36, -1);
    const lLeg = solveTwoBoneIK(rig.hipX - 10, rig.hipY, rig.lFootX, rig.lFootY, 56, 56, -1);
    const rLeg = solveTwoBoneIK(rig.hipX + 10, rig.hipY, rig.rFootX, rig.rFootY, 56, 56, 1);
    const c = escapeXml(rig.color || "#202832");
    lines.push(`<g stroke="${c}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none">`);
    lines.push(`<circle cx="${headX.toFixed(1)}" cy="${headY.toFixed(1)}" r="16" fill="#ffffff"/>`);
    lines.push(`<line x1="${rig.hipX.toFixed(1)}" y1="${rig.hipY.toFixed(1)}" x2="${chestX.toFixed(1)}" y2="${chestY.toFixed(1)}"/>`);
    lines.push(`<polyline points="${(chestX - 10).toFixed(1)},${(chestY + 8).toFixed(1)} ${lArm.midX.toFixed(1)},${lArm.midY.toFixed(1)} ${lArm.endX.toFixed(1)},${lArm.endY.toFixed(1)}"/>`);
    lines.push(`<polyline points="${(chestX + 10).toFixed(1)},${(chestY + 8).toFixed(1)} ${rArm.midX.toFixed(1)},${rArm.midY.toFixed(1)} ${rArm.endX.toFixed(1)},${rArm.endY.toFixed(1)}"/>`);
    lines.push(`<polyline points="${(rig.hipX - 10).toFixed(1)},${rig.hipY.toFixed(1)} ${lLeg.midX.toFixed(1)},${lLeg.midY.toFixed(1)} ${lLeg.endX.toFixed(1)},${lLeg.endY.toFixed(1)}"/>`);
    lines.push(`<polyline points="${(rig.hipX + 10).toFixed(1)},${rig.hipY.toFixed(1)} ${rLeg.midX.toFixed(1)},${rLeg.midY.toFixed(1)} ${rLeg.endX.toFixed(1)},${rLeg.endY.toFixed(1)}"/>`);
    lines.push("</g>");
  }

  lines.push("</svg>");
  return lines.join("\n");
}
