// @ts-nocheck — Legacy Studio controller remains temporarily unchecked; reusable modules are checked by the project TypeScript build.
import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  PROJECT_SCHEMA as SCHEMA,
  PROJECT_VERSION as VERSION,
  MAX_FRAMES,
  MAX_PROJECT_FILE_BYTES,
  MAX_LAYERS_PER_FRAME,
  MAX_FRAME_LAYER_CELLS,
  RESOLUTION_PRESETS,
  stabilizePoints,
  constrainShapePoint,
  strokeBounds,
  strokeInsideLasso,
  findStrokeAt,
  selectionBounds,
  fileSafeName,
  zipCrc32,
  scanlineFloodFill,
  interpolateCameraAt,
  createDefaultRigPose,
  interpolateRigAt,
  tweenStrokes,
  extractWaveformPeaks,
  detectVisemesFromSamples,
  buildFrameSvg,
  clampLoopRange,
  computeMirroredRigPose,
  rotatePointAroundPivot,
  transformStrokePoints,
  computeVelocityPressure,
  snapPointToRuler,
  clampAudioClip,
  audioSampleTimeForFrame,
  buildAudioPlaybackSchedule,
  resolveFontCss,
  extractMagicWandRegion,
  createLocomotionRigCycle,
  createContactSheetLayout,
  getOnionComparisonFrames,
  interpolateGroupTransformAt,
  sliceSpriteSheet,
  sortRasterSequenceFiles,
  MAX_RASTER_ASSET_BYTES,
  MAX_PROJECT_RASTER_BYTES,
  MAX_PROJECT_RASTER_PIXELS,
} from "./logic.ts";
import { encodeAnimatedGif } from "./gifEncoder.ts";
import { exportProjectMp4 } from "./mp4Exporter.ts";
import { exportProjectWebM } from "./webmExporter.ts";
import { drawRigPose, hitTestRigHandle } from "./rigRenderer.ts";
import { createStudioModals } from "./modals.ts";
import { createStudioNavigation } from "./navigation.ts";
import { createStoredZip, readStoredZip } from "./projectPackage.ts";
import {
  hsvToHex,
  hexToHsv,
  hexToRgba,
  rgbToHex,
  clampRadialPosition,
  resolveRadialSelection,
} from "./uiHelpers.ts";
import {
  WORKSPACE_PRESETS,
  WORKSPACE_STORAGE_KEY,
  buildContextualInspectorSummary,
  resolveWorkspacePreset,
} from "./workspace.ts";
import {
  createAudioAsset,
  deleteAudioAsset,
  getAudioAsset,
  createRasterArtworkAssetRecord,
  getRasterArtworkAsset,
  getRasterArtworkAssets,
  saveRasterArtworkAssets,
  saveAudioAsset,
  saveAudioAssets,
  sha256Blob,
  auditAudioAssetStorage,
  MAX_AUDIO_ASSET_BYTES,
  MAX_DECODED_AUDIO_BYTES,
  MAX_PROJECT_DECODED_AUDIO_BYTES,
  MAX_PROJECT_PACKAGE_BYTES,
} from "./storage.ts";
import { normalizeStudioProject } from "./domain/projectNormalization.ts";
import {
  createProjectSaveSnapshot,
  isProjectSaveCurrent,
  isProjectSaveSessionCurrent,
} from "./domain/projectSave.ts";
import { validateStudioProject } from "./domain/projectValidation.ts";
import {
  collectProjectHistoryReferenceIds,
  createProjectHistorySnapshot,
  hydrateProjectHistorySnapshot,
  recordProjectHistoryChange,
  takeProjectRedoSnapshot,
  takeProjectUndoSnapshot,
  type ProjectHistorySnapshot,
} from "./domain/projectHistory.ts";
import {
  RECOVERY_KEY,
  RECOVERY_STATUS_KEY,
  RECOVERY_LIMIT_CHARS,
  createRecoveryStatusRecord,
  parseLocalRecovery,
  parseRecoveryStatusRecord,
  serializeLocalRecovery,
} from "./domain/projectRecovery.ts";
import type { StrokePoint, StudioStroke } from "./domain/constants.ts";
import type {
  AnimationFrame,
  ReferenceImage,
  StudioLayer,
  StudioProjectDocument,
  RasterArtworkAsset,
  RasterCel,
} from "./domain/project.ts";
import type { StudioSelectionState } from "./domain/selection.ts";
(() => {
  document.body.classList.add("af-nav-pending");
  "use strict";
  let W = CANVAS_WIDTH, H = CANVAS_HEIGHT;
  let appNavigation = null;
  const $ = (id) => document.getElementById(id);
  const stage = $("stageCanvas"), stageCtx = stage.getContext("2d");
  let project: StudioProjectDocument,
    currentFrame: StudioSelectionState["currentFrame"] = 0,
    selectedFrameIndices: StudioSelectionState["selectedFrameIndices"] = new Set([0]),
    lastSelectedFrame: StudioSelectionState["lastSelectedFrame"] = 0,
    selectedLayerId: StudioSelectionState["selectedLayerId"] = "layer-1",
    activeTool="pencil", onion=false, gridMode=0, symmetryMode=0, loopPlayback=true, activeInspectorTab="draw", playing=false, playHandle=0, lastTick=0, zoom=100;
  let projectEditGeneration = 0, projectSessionGeneration = 0;
  let undoStack: ProjectHistorySnapshot[] = [], redoStack: ProjectHistorySnapshot[] = [], activeStroke: StudioStroke | null = null, strokeBefore: ProjectHistorySnapshot | null = null, dirty=false, toastTimer=0, modalResolve=null;
  let selectedStrokeIndex: StudioSelectionState["selectedStrokeIndex"] = -1,
    selectedStrokeIndices: StudioSelectionState["selectedStrokeIndices"] = [],
    selectionDrag=null,
    lassoPoints: StrokePoint[] | null = null,
    strokeClipboard: StudioStroke[] = [],
    autosaveTimer=0, autosaveWarningShown=false, backgroundEditing=false;
  let selectedReferenceId=null, referenceDrag=null, hoverPoint=null, panDrag=null, opacitySnapshotTaken=false, activeEraserPreview=null;
  let xsheetOpen=false, cameraPreviewEnabled=true, activeRigDrag=null, fxSnapshotTaken=false;
  const audioBuffers=new Map();
  const missingAudioTrackIds=new Set();
  const memoryLimitedAudioTrackIds=new Set();
  let audioHydrationGeneration=0, audioOperationGeneration=0, audioImportGeneration=0, referenceImportGeneration=0;
  let activeTrackId=null, activeAudioSources=[], audioCtx=null, audioMuted=false, loadedAudioBuffer=null;
  let audioStripOpen=false, audioRecorder=null, audioRecorderStream=null, audioRecording=false, audioMicRequestPending=false, audioStripDrag=null, lastAudioGrainAt=0;
  let collabSocket=null, collabRoomId="studio-cut-01", collabArtistName="Artist", collabClientId=null, collabPeers=[], isRemoteUpdate=false, lastCursorSentAt=0;
  let viewFlipped=false, viewAngleDeg=0, viewPanX=0, viewPanY=0, rotateDrag=null, focusMode=false, spaceDown=false, spaceUsedForPan=false, soloLayerId=null;
  let rulerGuide={mode:"off",cx:CANVAS_WIDTH/2,cy:CANVAS_HEIGHT/2,angleDeg:0,rx:160,ry:95}, rulerDrag=null;
  let lastStrokePointTime=0, textFontSize=28, textFontFamily="sans", textFontWeight="700", inlineTextState=null, wandTolerance=28;
  let onionBefore=1, onionAfter=1, onionOpacity=0.24, onionRigGhost=true;
  let loopStart=null, loopEnd=null, quickstartDismissed=false, touchGesture=null;
  const THEME_KEY = "animeforge.theme";
  let activeWorkspace = "animation";
  const DEFAULT_SWATCHES=["#202832","#ffffff","#e05a6d","#f2b66d","#63d7bd","#3b9ae1","#8e6cef","#5a6778"];
  let recentSwatches=[...DEFAULT_SWATCHES];
  let eraserPreviewSurface=null, onionTintSurface=null, sampleCanvasSurface=null, clipScratchSurface=null;
  const fillImageCache = new Map();
  const ICO_EYE_ON='<svg class="ico" viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const ICO_EYE_OFF='<svg class="ico" viewBox="0 0 24 24"><path d="M9.9 4.2A10.9 10.9 0 0 1 12 4c6.5 0 10 8 10 8a18.5 18.5 0 0 1-2.2 3.2"/><path d="M6.6 6.6A18.3 18.3 0 0 0 2 12s3.5 8 10 8a9.8 9.8 0 0 0 5.4-1.6"/><path d="m2 2 20 20"/></svg>';
  const ICO_LOCK='<svg class="ico" viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const ICO_UNLOCK='<svg class="ico" viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/></svg>';
  const ICO_UP='<svg class="ico" viewBox="0 0 24 24"><path d="m18 15-6-6-6 6"/></svg>';
  const ICO_DOWN='<svg class="ico" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
  const ICO_DEL='<svg class="ico" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  const referenceImageCache = new Map();
  const referenceAssetStore = new Map<string, string>();
  const makeId = (prefix) => prefix + "-" + Math.random().toString(36).slice(2,9);
  const emptyLayer = (name="Layer 1", id="layer-1"): StudioLayer => ({id,name,visible:true,locked:false,alphaLock:false,clipToBelow:false,opacity:1,blendMode:"source-over",groupId:null,fx:{blurPx:0,brightness:100},strokes:[]});
  const emptyFrame = (layers: StudioLayer[]): AnimationFrame => ({duration:1,viseme:"rest",layers:layers.map(l=>({...l,fx:{...(l.fx||{blurPx:0,brightness:100})},strokes:l.holdOnBlankFrame?clone(l.strokes||[]):[],rasterCelId:l.holdOnBlankFrame?(l.rasterCelId||null):null}))});
  function setStageResolution(nextW, nextH) {
    W = Math.max(320, Math.min(3840, Math.round(nextW || 960)));
    H = Math.max(240, Math.min(2160, Math.round(nextH || 540)));
    stage.width = W;
    stage.height = H;
    if(rulerGuide.mode==="off"){rulerGuide.cx=W/2;rulerGuide.cy=H/2;}
    eraserPreviewSurface = onionTintSurface = sampleCanvasSurface = clipScratchSurface = null;
    clearLayerBitmapCache();
    updateZoom(zoom);
    fitStageZoom();
  }
  function resetAudioRuntime(){
    referenceImportGeneration++;
    audioHydrationGeneration++;
    audioOperationGeneration++;
    audioImportGeneration++;
    // A project switch invalidates pending imports/recordings. Stop microphone
    // capture now; the eventual onstop callback also checks its generation.
    if(audioRecorder&&audioRecorder.state!=="inactive"){
      try{audioRecorder.stop();}catch(_){}
    }
    if(audioRecorderStream){
      audioRecorderStream.getTracks().forEach(track=>track.stop());
      audioRecorderStream=null;
    }
    audioRecorder=null;
    audioRecording=false;
    audioMicRequestPending=false;
    if($("recordAudioBtn")){
      $("recordAudioBtn").disabled=false;
      $("recordAudioBtn").textContent="● Mic";
      $("recordAudioBtn").classList.remove("rec-active");
    }
    audioBuffers.clear();
    missingAudioTrackIds.clear();
    memoryLimitedAudioTrackIds.clear();
    activeTrackId=null;
    loadedAudioBuffer=null;
  }
  function newProject(name="Untitled animation"): StudioProjectDocument {
    const layer=emptyLayer("Drawing", "layer-1");
    return {schema:SCHEMA,schema_version:VERSION,project_id:makeId("project"),name,canvas:{width:W,height:H,background:"#ffffff"},fps:12,groups:[],references:[],rasterAssets:[],rasterCels:[],audio:null,audioTracks:[],frames:[{duration:1,viseme:"rest",layers:[layer],groupTransforms:{}}],created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
  }

  function makeStarterAnimation(): StudioProjectDocument {
    const sample=newProject("Bouncing ball · editable sample");sample.fps=12;
    const positions=[{x:280,y:400,rx:33,ry:27},{x:330,y:366,rx:32,ry:30},{x:380,y:300,rx:31,ry:33},{x:430,y:226,rx:30,ry:34},{x:480,y:188,rx:30,ry:34},{x:530,y:224,rx:31,ry:33},{x:580,y:300,rx:32,ry:31},{x:630,y:366,rx:34,ry:28}];
    const line=(tool,color,size,points,extra={})=>({tool,color,size,brushStyle:"pencil",stabilizer:0,filled:false,points,...extra});
    sample.frames=positions.map(pos=>{
      const floor=emptyLayer("Ground","layer-1"),character=emptyLayer("Ball","layer-2");
      floor.strokes.push(line("line","#8291a4",3,[{x:120,y:452,pressure:.5},{x:840,y:452,pressure:.5}]));
      character.strokes.push(line("ellipse","#1e4251",5,[{x:pos.x-pos.rx,y:pos.y-pos.ry,pressure:.5},{x:pos.x+pos.rx,y:pos.y+pos.ry,pressure:.5}],{filled:true,fillColor:"#57d3b4",fillType:"solid",fillEndColor:"#57d3b4",gradientDirection:"horizontal"}));
      character.strokes.push(line("ellipse","#173b48",3,[{x:pos.x-10,y:pos.y-3,pressure:.5},{x:pos.x-4,y:pos.y+4,pressure:.5}],{filled:true,fillColor:"#173b48",fillType:"solid"}));
      character.strokes.push(line("ellipse","#173b48",3,[{x:pos.x+5,y:pos.y-3,pressure:.5},{x:pos.x+11,y:pos.y+4,pressure:.5}],{filled:true,fillColor:"#173b48",fillType:"solid"}));
      character.strokes.push(line("pencil","#173b48",3,[{x:pos.x-6,y:pos.y+12,pressure:.5},{x:pos.x,y:pos.y+16,pressure:.5},{x:pos.x+7,y:pos.y+11,pressure:.5}]));
      return{duration:1,layers:[floor,character]};
    });
    return sample;
  }
  project=newProject();
  // Bounded per-layer raster cache: clean layers are rasterised once and reused
  // for the stage, onion skin and frame thumbnails. Dirty layers are invalidated
  // at the point of mutation. The cap keeps memory predictable on 4 GB devices.
  const LAYER_CACHE_LIMIT_BYTES = 24 * 1024 * 1024;
  const layerBitmapCache = new Map(); // LRU: layer object -> { canvas, bytes }
  const rasterArtworkImageCache = new Map<string, HTMLImageElement>();
  const rasterArtworkUrlCache = new Map<string, string>();
  let layerCacheBytes = 0;
  const perf = {renders:0,lastRenderMs:0,totalRenderMs:0,maxRenderMs:0,cacheHits:0,cacheMisses:0,cacheEvictions:0,cacheInvalidations:0,thumbnailCacheHits:0,thumbnailCacheMisses:0,thumbnailCacheEvictions:0};
  function clearLayerBitmapCache(){layerBitmapCache.clear();layerCacheBytes=0;clearFrameThumbCache();}
  function invalidateLayerBitmap(layer){
    if(!layer)return;
    const entry=layerBitmapCache.get(layer);
    if(entry){layerBitmapCache.delete(layer);layerCacheBytes=Math.max(0,layerCacheBytes-entry.bytes);perf.cacheInvalidations++;}
  }
  function createLayerBitmapCanvas(){
    if(typeof OffscreenCanvas!=="undefined"){
      try{const canvas=new OffscreenCanvas(W,H);const context=canvas.getContext("2d",{alpha:true,desynchronized:true});if(context)return{canvas,context};}catch(_){}
    }
    const canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;
    const context=canvas.getContext("2d",{alpha:true,desynchronized:true});
    if(!context)throw new Error("Could not create a 2D layer rendering context.");
    return{canvas,context};
  }
  function getLayerBitmap(layer){
    const cached=layerBitmapCache.get(layer);
    if(cached){layerBitmapCache.delete(layer);layerBitmapCache.set(layer,cached);perf.cacheHits++;return cached.canvas;}
    perf.cacheMisses++;
    const surface=createLayerBitmapCanvas();const canvas=surface.canvas,context=surface.context;
    const rasterCel=layer.rasterCelId?(project.rasterCels||[]).find(cel=>cel.id===layer.rasterCelId):null;
    const rasterAsset=rasterCel?(project.rasterAssets||[]).find(asset=>asset.id===rasterCel.assetId):null;
    const rasterImage=rasterAsset?ensureRasterArtworkImage(rasterAsset):null;
    if(rasterCel&&rasterImage&&rasterImage.complete&&rasterImage.naturalWidth){
      context.save();
      context.globalAlpha=Math.max(0,Math.min(1,rasterCel.opacity??1));
      if(rasterCel.flipX||rasterCel.flipY){
        context.translate(rasterCel.flipX?rasterCel.x*2+rasterCel.width:0,rasterCel.flipY?rasterCel.y*2+rasterCel.height:0);
        context.scale(rasterCel.flipX?-1:1,rasterCel.flipY?-1:1);
      }
      context.drawImage(rasterImage,rasterCel.x,rasterCel.y,rasterCel.width,rasterCel.height);
      context.restore();
    }
    for(const stroke of layer.strokes)drawStroke(context,stroke);
    const bytes=W*H*4;
    if(bytes<=LAYER_CACHE_LIMIT_BYTES){
      while(layerCacheBytes+bytes>LAYER_CACHE_LIMIT_BYTES&&layerBitmapCache.size){
        const oldestKey=layerBitmapCache.keys().next().value;
        const oldest=layerBitmapCache.get(oldestKey);
        layerBitmapCache.delete(oldestKey);layerCacheBytes=Math.max(0,layerCacheBytes-oldest.bytes);perf.cacheEvictions++;
      }
      layerBitmapCache.set(layer,{canvas,bytes});layerCacheBytes+=bytes;
    }
    return canvas;
  }
  // Timeline thumbnails use the same rasterised layer surfaces as the stage.
  // Only near-visible cards are rasterised; a byte-bounded LRU keeps memory stable.
  const FRAME_THUMB_WIDTH = 184, FRAME_THUMB_HEIGHT = 104;
  const FRAME_THUMB_LIMIT_BYTES = 4 * 1024 * 1024;
  const frameThumbCache = new Map();
  const frameThumbRevision = new WeakMap();
  let frameThumbBytes = 0, allFrameThumbRevision = 0, frameThumbObserver = null;
  function clearFrameThumbCache(){frameThumbCache.clear();frameThumbBytes=0;}
  function invalidateFrameThumbnail(frame){
    if(!frame)return;
    frameThumbRevision.set(frame,(frameThumbRevision.get(frame)||0)+1);
    const entry=frameThumbCache.get(frame);
    if(entry){frameThumbCache.delete(frame);frameThumbBytes=Math.max(0,frameThumbBytes-entry.bytes);}
  }
  function invalidateAllFrameThumbnails(){allFrameThumbRevision++;clearFrameThumbCache();}
  function getFrameThumbnail(frame){
    const revision=frameThumbRevision.get(frame)||0;
    const cached=frameThumbCache.get(frame);
    if(cached&&cached.revision===revision&&cached.globalRevision===allFrameThumbRevision){
      frameThumbCache.delete(frame);frameThumbCache.set(frame,cached);perf.thumbnailCacheHits++;return cached.canvas;
    }
    if(cached){frameThumbCache.delete(frame);frameThumbBytes=Math.max(0,frameThumbBytes-cached.bytes);}
    perf.thumbnailCacheMisses++;
    let canvas=null,ctx=null;
    if(typeof OffscreenCanvas!=="undefined"){
      try{canvas=new OffscreenCanvas(FRAME_THUMB_WIDTH,FRAME_THUMB_HEIGHT);ctx=canvas.getContext("2d");}catch(_){canvas=null;ctx=null;}
    }
    if(!ctx){canvas=document.createElement("canvas");canvas.width=FRAME_THUMB_WIDTH;canvas.height=FRAME_THUMB_HEIGHT;ctx=canvas.getContext("2d");}
    if(!ctx)throw new Error("Could not create a timeline thumbnail surface.");
    ctx.clearRect(0,0,FRAME_THUMB_WIDTH,FRAME_THUMB_HEIGHT);ctx.fillStyle=project.canvas.background||"#ffffff";ctx.fillRect(0,0,FRAME_THUMB_WIDTH,FRAME_THUMB_HEIGHT);
    for(const layer of frame.layers){const group=groupForLayer(layer);if(!layer.visible||layer.opacity<=0||(group&&group.visible===false))continue;const bitmap=getLayerBitmap(layer);ctx.save();ctx.globalAlpha=layer.opacity;ctx.globalCompositeOperation=layer.blendMode||"source-over";ctx.drawImage(bitmap,0,0,W,H,0,0,FRAME_THUMB_WIDTH,FRAME_THUMB_HEIGHT);ctx.restore();}
    const bytes=FRAME_THUMB_WIDTH*FRAME_THUMB_HEIGHT*4;
    while(frameThumbBytes+bytes>FRAME_THUMB_LIMIT_BYTES&&frameThumbCache.size){const oldestKey=frameThumbCache.keys().next().value;const oldest=frameThumbCache.get(oldestKey);frameThumbCache.delete(oldestKey);frameThumbBytes=Math.max(0,frameThumbBytes-oldest.bytes);perf.thumbnailCacheEvictions++;}
    if(bytes<=FRAME_THUMB_LIMIT_BYTES){frameThumbCache.set(frame,{canvas,bytes,revision,globalRevision:allFrameThumbRevision});frameThumbBytes+=bytes;}
    return canvas;
  }
  function performanceSummary(){
    const avg=perf.renders?perf.totalRenderMs/perf.renders:0;
    return {renders:perf.renders,lastRenderMs:perf.lastRenderMs,averageRenderMs:avg,maxRenderMs:perf.maxRenderMs,cacheHits:perf.cacheHits,cacheMisses:perf.cacheMisses,cacheEvictions:perf.cacheEvictions,cacheInvalidations:perf.cacheInvalidations,cacheEntries:layerBitmapCache.size,cacheBytes:layerCacheBytes,thumbnailCacheHits:perf.thumbnailCacheHits,thumbnailCacheMisses:perf.thumbnailCacheMisses,thumbnailCacheEvictions:perf.thumbnailCacheEvictions,thumbnailCacheEntries:frameThumbCache.size,thumbnailCacheBytes:frameThumbBytes};
  }
  window.__ANIMEFORGE_PERF__={snapshot:performanceSummary,reset(){Object.assign(perf,{renders:0,lastRenderMs:0,totalRenderMs:0,maxRenderMs:0,cacheHits:0,cacheMisses:0,cacheEvictions:0,cacheInvalidations:0,thumbnailCacheHits:0,thumbnailCacheMisses:0,thumbnailCacheEvictions:0});}};
  window.__ANIMEFORGE_AUDIO_ASSET_AUDIT__ = async () => {
    let localRecoveryRaw: string | null = null;
    let localRecoveryReadFailed = false;
    let recoveryStatusPresent = false;
    try {
      localRecoveryRaw = localStorage.getItem(RECOVERY_KEY);
      recoveryStatusPresent = Boolean(localStorage.getItem(RECOVERY_STATUS_KEY));
    } catch (_) {
      localRecoveryReadFailed = true;
    }

    const report = await auditAudioAssetStorage({
      activeProject: project || null,
      undoSnapshots: [...undoStack],
      redoSnapshots: [...redoStack],
      localRecoveryRaw,
      localRecoveryReadFailed,
      recoveryStatusPresent,
    });
    console.info("[AnimeForge] Read-only audio asset inventory", report);
    return report;
  };

  function clone(value){return JSON.parse(JSON.stringify(value));}
  function normalizeProject(data: unknown): StudioProjectDocument {
    return normalizeStudioProject(data, makeId);
  }
  function registerReferenceAssets(data: Pick<StudioProjectDocument, "references">): void {for(const ref of data.references||[])if(typeof ref.dataUrl==="string")referenceAssetStore.set(ref.id,ref.dataUrl);}
  function historySnapshot(): ProjectHistorySnapshot {
    return createProjectHistorySnapshot(project);
  }
  function hydrateHistorySnapshot(raw: ProjectHistorySnapshot): unknown {
    return hydrateProjectHistorySnapshot(raw, (referenceId) => referenceAssetStore.get(referenceId));
  }
  function pruneReferenceAssetStore(): void {
    const wanted = collectProjectHistoryReferenceIds(project, [...undoStack, ...redoStack]);
    for (const id of referenceAssetStore.keys()) {
      if (!wanted.has(id)) referenceAssetStore.delete(id);
    }
  }
  function selectedReference(): ReferenceImage | null {return project.references.find(ref=>ref.id===selectedReferenceId)||null;}
  function clearReferenceImageCache(){referenceImageCache.clear();}
  function clearRasterArtworkImageCache(){
    rasterArtworkImageCache.clear();
    for(const url of rasterArtworkUrlCache.values())URL.revokeObjectURL(url);
    rasterArtworkUrlCache.clear();
  }
  function ensureRasterArtworkImage(asset: RasterArtworkAsset){
    if(!asset)return null;
    let image=rasterArtworkImageCache.get(asset.id);
    if(image)return image;
    const url=rasterArtworkUrlCache.get(asset.id);
    if(!url)return null;
    image=new Image();
    image.onload=()=>{
      if(rasterArtworkImageCache.get(asset.id)!==image)return;
      clearLayerBitmapCache();
      invalidateAllFrameThumbnails();
      renderAll();
    };
    image.onerror=()=>toast(`Could not decode artwork image: ${asset.name||"artwork"}`);
    image.src=url;
    rasterArtworkImageCache.set(asset.id,image);
    return image;
  }
  async function hydrateRasterArtworkForProject(targetProject: StudioProjectDocument){
    const metadata=targetProject.rasterAssets||[];
    const needed=metadata.filter(asset=>!rasterArtworkUrlCache.has(asset.id));
    if(!needed.length)return [];
    const records=await getRasterArtworkAssets(needed.map(asset=>asset.id));
    const byId=new Map(records.map(record=>[record.id,record]));
    const missing=[];
    for(const asset of needed){
      const record=byId.get(asset.id);
      if(!record||record.size!==asset.size||record.sha256!==asset.sha256||record.mimeType!==asset.mimeType){
        missing.push(asset.name||asset.id);
        continue;
      }
      rasterArtworkUrlCache.set(asset.id,URL.createObjectURL(record.blob));
    }
    clearLayerBitmapCache();
    invalidateAllFrameThumbnails();
    renderAll();
    if(missing.length)toast(`Missing or damaged artwork assets: ${missing.slice(0,3).join(", ")}${missing.length>3?"…":""}`);
    return missing;
  }
  async function preloadRasterArtworkForFrame(frameIndex: number){
    const frame=project.frames[frameIndex];
    if(!frame)return;
    const celIds=new Set((frame.layers||[]).map(layer=>layer.rasterCelId).filter(Boolean));
    const celMap=new Map((project.rasterCels||[]).map(cel=>[cel.id,cel]));
    const assetIds=new Set(Array.from(celIds).map(id=>celMap.get(id)?.assetId).filter(Boolean));
    const assetMap=new Map((project.rasterAssets||[]).map(asset=>[asset.id,asset]));
    for(const assetId of assetIds){
      const metadata=assetMap.get(assetId);
      if(!metadata)throw new Error("A frame references artwork that is not in this project.");
      const image=ensureRasterArtworkImage(metadata);
      if(!image)throw new Error("Artwork media is missing from local storage: "+metadata.name);
      if(!image.complete){
        if(typeof image.decode==="function")await image.decode();
        else await new Promise((resolve,reject)=>{
          image.addEventListener("load",resolve,{once:true});
          image.addEventListener("error",()=>reject(new Error("Could not decode artwork: "+metadata.name)),{once:true});
        });
      }
      if(!image.naturalWidth)throw new Error("Could not decode artwork: "+metadata.name);
    }
  }
  async function preloadRasterArtworkForProject(){
    await hydrateRasterArtworkForProject(project);
    for(let frameIndex=0;frameIndex<project.frames.length;frameIndex++)await preloadRasterArtworkForFrame(frameIndex);
  }
  function ensureReferenceImage(ref){if(!ref)return null;let image=referenceImageCache.get(ref.id);if(image)return image;image=new Image();image.onload=()=>{renderStage();};image.onerror=()=>{toast(`Could not decode reference image: ${ref.name||"image"}`);};image.src=ref.dataUrl;referenceImageCache.set(ref.id,image);return image;}
  function drawReferenceImages(ctx){for(const ref of project.references||[]){if(ref.visible===false||!(ref.opacity>0))continue;const image=ensureReferenceImage(ref);if(!image||!image.complete||!image.naturalWidth)continue;ctx.save();ctx.globalAlpha=Math.max(0,Math.min(1,ref.opacity));if(ref.flipX){ctx.translate(ref.x+ref.width,ref.y);ctx.scale(-1,1);ctx.drawImage(image,0,0,ref.width,ref.height);}else ctx.drawImage(image,ref.x,ref.y,ref.width,ref.height);ctx.restore();}}
  function hitReference(point){for(let i=(project.references||[]).length-1;i>=0;i--){const ref=project.references[i];if(ref.visible!==false&&point.x>=ref.x&&point.x<=ref.x+ref.width&&point.y>=ref.y&&point.y<=ref.y+ref.height)return ref;}return null;}
  function renderReferenceProperties(){const ref=selectedReference(),panel=$("referenceProperties");panel.classList.toggle("hidden",!ref);if(!ref)return;for(const [id,key] of [["referenceX","x"],["referenceY","y"],["referenceWidth","width"],["referenceHeight","height"]])if(document.activeElement!==$(id))$(id).value=String(Math.round(ref[key]));if(document.activeElement!==$("referenceOpacity"))$("referenceOpacity").value=String(Math.round(ref.opacity*100));$("referenceOpacityOutput").textContent=`${Math.round(ref.opacity*100)}%`;$("referenceFlipX").checked=ref.flipX===true;}
  function renderReferences(){const list=$("referenceList");list.innerHTML="";const refs=project.references||[];if(!refs.length){const empty=document.createElement("div");empty.className="reference-empty";empty.textContent="No reference guides yet. Import PNG, JPEG or WebP.";list.append(empty);}for(const ref of refs){const row=document.createElement("div");row.className="reference-row"+(ref.id===selectedReferenceId?" selected":"");const eye=document.createElement("button");eye.innerHTML=ref.visible===false?ICO_EYE_OFF:ICO_EYE_ON;eye.title=ref.visible===false?"Show reference":"Hide reference";eye.onclick=()=>{snapshot();ref.visible=ref.visible===false;if(!ref.visible)referenceImageCache.delete(ref.id);markDirty(false,false);renderReferences();renderStage();};const lock=document.createElement("button");lock.innerHTML=ref.locked?ICO_LOCK:ICO_UNLOCK;lock.title=ref.locked?"Unlock reference":"Lock reference";lock.onclick=()=>{snapshot();ref.locked=!ref.locked;markDirty(false,false);renderReferences();renderStage();};const name=document.createElement("button");name.className="reference-name";name.textContent=ref.name||"Reference image";name.title="Select guide · drag to move";name.onclick=()=>{selectedReferenceId=ref.id;setTool("reference");renderReferences();renderReferenceProperties();renderStage();};const del=document.createElement("button");del.innerHTML=ICO_DEL;del.title="Remove reference";del.onclick=()=>removeReference(ref.id);row.append(eye,lock,name,del);list.append(row);}renderReferenceProperties();}
  function fitReference(ref){const image=ensureReferenceImage(ref);if(!image||!image.naturalWidth){toast("Reference image is still loading");return;}const scale=Math.min(W*.82/image.naturalWidth,H*.82/image.naturalHeight);ref.width=Math.max(1,Math.round(image.naturalWidth*scale));ref.height=Math.max(1,Math.round(image.naturalHeight*scale));ref.x=Math.round((W-ref.width)/2);ref.y=Math.round((H-ref.height)/2);}
  function removeReference(id){const index=project.references.findIndex(ref=>ref.id===id);if(index<0)return;snapshot();const [removed]=project.references.splice(index,1);referenceImageCache.delete(id);if(selectedReferenceId===id)selectedReferenceId=null;markDirty(false,false);renderReferences();renderStage();pruneReferenceAssetStore();toast(`Reference removed: ${removed.name||"image"}`);}
  async function importReferenceFile(file){
    if(!file)return;
    if(!["image/png","image/jpeg","image/webp"].includes(file.type)){toast("Choose a PNG, JPEG or WebP image");return;}
    if(file.size>8*1024*1024){toast("Reference image must be 8 MB or smaller");return;}
    if((project.references||[]).length>=8){toast("Maximum of 8 reference images in this alpha version");return;}

    const targetProjectId=project.project_id;
    const importGeneration=referenceImportGeneration;
    const assertReferenceImportTarget=()=>{
      if(importGeneration!==referenceImportGeneration||project?.project_id!==targetProjectId){
        throw new Error("The active project changed while the reference image was being prepared. The image was not added.");
      }
    };
    let bitmap=null;
    try{
      if(typeof createImageBitmap==="function"){
        bitmap=await createImageBitmap(file);
      }else{
        bitmap=await new Promise((resolve,reject)=>{
          const image=new Image(),url=URL.createObjectURL(file);
          image.onload=()=>{URL.revokeObjectURL(url);resolve(image);};
          image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Image could not be opened"));};
          image.src=url;
        });
      }
      assertReferenceImportTarget();

      const maxDimension=1600;
      const scale=Math.min(1,maxDimension/bitmap.width,maxDimension/bitmap.height);
      const width=Math.max(1,Math.round(bitmap.width*scale));
      const height=Math.max(1,Math.round(bitmap.height*scale));
      const canvas=document.createElement("canvas");
      canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext("2d");
      if(!ctx)throw new Error("Could not create image conversion canvas");
      ctx.fillStyle="#ffffff";ctx.fillRect(0,0,width,height);
      ctx.drawImage(bitmap,0,0,width,height);
      if(bitmap.close){bitmap.close();bitmap=null;}

      let blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.82));
      assertReferenceImportTarget();
      if(!blob)throw new Error("Could not encode reference image");
      if(blob.size>650*1024){
        blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.65));
        assertReferenceImportTarget();
      }
      if(!blob||blob.size>650*1024)throw new Error("Compressed reference is still too large; choose a smaller image");

      const dataUrl=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(new Error("Could not read converted reference"));
        reader.readAsDataURL(blob);
      });
      assertReferenceImportTarget();

      // Recheck limits at commit time: another import may have completed while
      // this file was being decoded and compressed.
      const references=project.references||[];
      if(references.length>=8)throw new Error("Maximum of 8 reference images in this alpha version");
      const total=references.reduce((sum,ref)=>sum+(ref.dataUrl?.length||0),0)+dataUrl.length;
      const decodedPixels=references.reduce((sum,ref)=>sum+(ref.assetWidth||ref.width)*(ref.assetHeight||ref.height),0)+width*height;
      if(decodedPixels>8000000)throw new Error("Reference images exceed the 32 MiB decoded-pixel budget; remove an image or use a smaller one");
      if(total>1250000)throw new Error("Project reference-image storage limit reached. Remove an image or use a smaller one");

      const ref={id:makeId("reference"),name:file.name.replace(/\.[^.]+$/,""),dataUrl,assetWidth:width,assetHeight:height,x:0,y:0,width,height,opacity:.35,visible:true,locked:false,flipX:false};
      const scaleToCanvas=Math.min(W*.82/width,H*.82/height);
      ref.width=Math.round(width*scaleToCanvas);ref.height=Math.round(height*scaleToCanvas);
      ref.x=Math.round((W-ref.width)/2);ref.y=Math.round((H-ref.height)/2);
      assertReferenceImportTarget();
      snapshot();
      referenceAssetStore.set(ref.id,dataUrl);
      project.references.push(ref);
      selectedReferenceId=ref.id;
      ensureReferenceImage(ref);
      markDirty(false,false);renderReferences();renderStage();pruneReferenceAssetStore();
      toast("Reference imported · use R to move it");
    }catch(err){
      toast(`Reference import failed: ${err?.message||"image could not be processed"}`);
    }finally{
      if(bitmap?.close)bitmap.close();
    }
  }
  function setSelection(indices){const layer=layerNow();const count=layer?.strokes?.length||0;selectedStrokeIndices=[...new Set(indices)].filter(i=>Number.isInteger(i)&&i>=0&&i<count).sort((a,b)=>a-b);selectedStrokeIndex=selectedStrokeIndices.length?selectedStrokeIndices[selectedStrokeIndices.length-1]:-1;const hasSel=selectedStrokeIndices.length>0;if($("selectionInfo"))$("selectionInfo").textContent=hasSel?`${selectedStrokeIndices.length} stroke${selectedStrokeIndices.length===1?"":"s"} selected · transform in stage bar`:"No strokes selected · transform & edit in top canvas bar";if(typeof renderContextBar==="function")renderContextBar();if(typeof renderInspectorContext==="function")renderInspectorContext();}
  function layerNow(): StudioLayer | undefined {return project.frames[currentFrame].layers.find(l=>l.id===selectedLayerId) || project.frames[currentFrame].layers.find(l=>l.visible) || project.frames[currentFrame].layers[0];}
  function persistLocalDraft(){
    try{
      const raw=serializeLocalRecovery(project,new Date().toISOString());
      if(raw.length>RECOVERY_LIMIT_CHARS){
        const failure=createRecoveryStatusRecord(project,new Date().toISOString(),raw.length);
        try{localStorage.setItem(RECOVERY_STATUS_KEY,JSON.stringify(failure));}catch(_){}
        let hasPrevious=false;try{hasPrevious=Boolean(localStorage.getItem(RECOVERY_KEY));}catch(_){}
        $("saveStatus").textContent=hasPrevious?"Too large · older backup retained":"Too large for browser recovery";
        if(!autosaveWarningShown){toast(hasPrevious?"This project is too large for browser recovery. An older backup was retained; download this project now.":"This project is too large for browser recovery. Download the project now.");autosaveWarningShown=true;}
        return false;
      }
      localStorage.setItem(RECOVERY_KEY,raw);
      try{localStorage.removeItem(RECOVERY_STATUS_KEY);}catch(_){}
      $("saveStatus").textContent=dirty?"Unsaved · local backup saved":"Local backup saved";
      return true;
    }catch(err){
      $("saveStatus").textContent="Local backup unavailable · download project";
      if(!autosaveWarningShown){toast("Browser storage is unavailable. Download your project regularly.");autosaveWarningShown=true;}
      return false;
    }
  }
  function scheduleAutosave(){clearTimeout(autosaveTimer);autosaveTimer=setTimeout(persistLocalDraft,650);}
  function markDirty(allFrames=false,visualChange=true){projectEditGeneration++;if(visualChange){if(allFrames)invalidateAllFrameThumbnails();else invalidateFrameThumbnail(project.frames[currentFrame]);}dirty=true;project.updated_at=new Date().toISOString();$("saveStatus").textContent="Unsaved changes";$("saveStatus").classList.add("unsaved");scheduleAutosave();if(!isRemoteUpdate&&collabSocket&&collabSocket.readyState===WebSocket.OPEN){collabSocket.send(JSON.stringify({type:"project:sync",opId:makeId("op"),projectSnapshot:project}));}}
  function snapshot(): void {
    recordProjectHistoryChange(undoStack, redoStack, historySnapshot());
    pruneReferenceAssetStore();
    updateUndoButtons();
  }
  function restoreSnapshot(raw: ProjectHistorySnapshot): void {clearLayerBitmapCache();clearReferenceImageCache();clearRasterArtworkImageCache();project=normalizeProject(hydrateHistorySnapshot(raw));if(project.canvas?.width&&project.canvas?.height&&(project.canvas.width!==W||project.canvas.height!==H))setStageResolution(project.canvas.width,project.canvas.height);currentFrame=Math.min(currentFrame,project.frames.length-1);selectedFrameIndices=new Set([currentFrame]);lastSelectedFrame=currentFrame;if(!project.frames[currentFrame].layers.some(l=>l.id===selectedLayerId))selectedLayerId=project.frames[currentFrame].layers[0]?.id;setSelection([]);void hydrateRasterArtworkForProject(project);void restoreAudioAssetsForProject(project);$("projectName").value=project.name;markDirty();renderAll();}
  function updateUndoButtons(){$("undoBtn").disabled=undoStack.length===0;$("redoBtn").disabled=redoStack.length===0;}
  function undo(): void {
    if (!undoStack.length) return;
    let previous: ProjectHistorySnapshot | null = null;
    try {
      previous = takeProjectUndoSnapshot(
        undoStack,
        redoStack,
        historySnapshot(),
        (raw) => { normalizeProject(hydrateHistorySnapshot(raw)); }
      );
      if (!previous) return;
      try {
        restoreSnapshot(previous);
      } catch (error) {
        // If an unexpected restore-stage error occurs, put the entry back.
        undoStack.push(previous);
        redoStack.pop();
        throw error;
      }
      pruneReferenceAssetStore();
      updateUndoButtons();
      toast("Undo");
    } catch (error) {
      updateUndoButtons();
      toast(`Undo unavailable · ${error?.message || "history entry could not be restored"}`);
    }
  }
  function redo(): void {
    if (!redoStack.length) return;
    let next: ProjectHistorySnapshot | null = null;
    try {
      next = takeProjectRedoSnapshot(
        undoStack,
        redoStack,
        historySnapshot(),
        (raw) => { normalizeProject(hydrateHistorySnapshot(raw)); }
      );
      if (!next) return;
      try {
        restoreSnapshot(next);
      } catch (error) {
        // If an unexpected restore-stage error occurs, put the entry back.
        redoStack.push(next);
        undoStack.pop();
        throw error;
      }
      pruneReferenceAssetStore();
      updateUndoButtons();
      toast("Redo");
    } catch (error) {
      updateUndoButtons();
      toast(`Redo unavailable · ${error?.message || "history entry could not be restored"}`);
    }
  }
  function toast(message,opts={}){const el=$("toast"),msg=$("toastMsg"),undoBtn=$("toastUndoBtn");if(msg)msg.textContent=message;else el.textContent=message;if(undoBtn){const showUndo=Boolean(opts&&opts.undo&&undoStack.length);undoBtn.classList.toggle("hidden",!showUndo);}el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),opts&&opts.undo?4000:2100);}
  if($("toastUndoBtn"))$("toastUndoBtn").onclick=()=>{undo();$("toast").classList.remove("show");};
  function confirmDialog(title,text,action="Continue",cancelAction="Cancel"){ $("modalTitle").textContent=title;$("modalText").textContent=text;$("modalText").classList.remove("hidden");$("modalInput").classList.add("hidden");$("modalConfirm").textContent=action;$("modalCancel").textContent=cancelAction;$("confirmModal").classList.add("open");return new Promise(resolve=>{modalResolve=resolve;}); }
  function confirmProjectReplacement(action="Replace project"){
    if(!dirty)return Promise.resolve(true);
    const currentName=project?.name||"Untitled animation";
    return confirmDialog(
      "Unsaved project changes",
      `"${currentName}" has unsaved edits. Continuing will discard them and replace the browser recovery draft. Save a project file first if you want to keep this work.`,
      action
    );
  }
  function promptDialog(title,defaultValue="",action="Save"){
    $("modalTitle").textContent=title;
    $("modalText").textContent="";
    $("modalText").classList.add("hidden");
    const input=$("modalInput");
    input.classList.remove("hidden");
    input.value=defaultValue;
    $("modalConfirm").textContent=action;
    $("modalCancel").textContent="Cancel";
    $("confirmModal").classList.add("open");
    setTimeout(()=>{input.focus();input.select();},0);
    return new Promise(resolve=>{
      modalResolve=(confirmed)=>resolve(confirmed?input.value:null);
    });
  }
  $("modalInput").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();$("modalConfirm").click();}else if(e.key==="Escape"){e.preventDefault();$("modalCancel").click();}});
  $("modalCancel").onclick=()=>{$("confirmModal").classList.remove("open");modalResolve?.(false);};
  $("modalConfirm").onclick=()=>{$("confirmModal").classList.remove("open");modalResolve?.(true);};
  function setInspectorTab(tab){
    activeInspectorTab=tab;
    document.querySelectorAll(".inspector-tab").forEach(btn=>{
      const on=btn.dataset.tab===tab;
      btn.classList.toggle("active",on);
      btn.setAttribute("aria-selected",String(on));
    });
    const map={draw:"tabDraw",layers:"tabLayers",scene:"tabScene"};
    Object.entries(map).forEach(([k,id])=>{if($(id))$(id).classList.toggle("active",k===tab);});
  }
  document.querySelectorAll(".inspector-tab").forEach(btn=>btn.addEventListener("click",()=>setInspectorTab(btn.dataset.tab)));
  function setTool(tool){
    activeTool=tool;
    document.body.dataset.activeTool=tool;
    if(radialPaletteOpen)syncRadialPaletteState();
    document.querySelectorAll(".tool[data-tool]").forEach(b=>b.classList.toggle("active",b.dataset.tool===tool));
    document.querySelectorAll(".toolbar .tool-group[open]").forEach(group=>group.removeAttribute("open"));
    document.querySelectorAll("#tabDraw [data-tool-scope]").forEach(section=>{
      const scope=(section.dataset.toolScope||"").split(/\s+/).filter(Boolean);
      section.hidden=!scope.includes(tool);
    });
    $("toolName").textContent=({pencil:"Brush",eraser:"Eraser",bucket:"Paint Bucket",select:"Select",lasso:"Lasso",wand:"Magic Wand",eyedropper:"Eyedropper",pan:"Pan",line:"Line",rectangle:"Rectangle",ellipse:"Ellipse",text:"Text",reference:"Reference",rig:"2D IK Rig"})[tool]||tool;
    $("canvasWrap").classList.toggle("pan-ready",tool==="pan"||spaceDown);
    stage.style.cursor=tool==="pan"?"grab":tool==="eraser"?"cell":tool==="text"?"text":(tool==="select"||tool==="reference"||tool==="rig")?"move":"crosshair";
    if(tool==="reference"||tool==="rig")setInspectorTab("scene");
    else if(tool==="pencil"||tool==="eraser"||tool==="bucket"||tool==="select"||tool==="lasso"||tool==="wand"||tool==="eyedropper"||tool==="pan"||tool==="line"||tool==="rectangle"||tool==="ellipse"||tool==="text")setInspectorTab("draw");
    if(typeof renderContextBar==="function")renderContextBar();
    renderStage();
  }
  document.querySelectorAll(".tool[data-tool]").forEach(b=>b.addEventListener("click",()=>setTool(b.dataset.tool)));
  function makeShapeFill(ctx,stroke,a,b){
    const start=stroke.fillColor||stroke.color||"#202832";
    if(!stroke.filled||stroke.fillType!=="gradient")return start;
    const end=stroke.fillEndColor||start;let x1=a.x,y1=a.y,x2=b.x,y2=b.y;
    const left=Math.min(a.x,b.x),right=Math.max(a.x,b.x),top=Math.min(a.y,b.y),bottom=Math.max(a.y,b.y);
    if(stroke.gradientDirection==="horizontal"){x1=left;y1=(top+bottom)/2;x2=right;y2=y1;}
    else if(stroke.gradientDirection==="vertical"){x1=(left+right)/2;y1=top;x2=x1;y2=bottom;}
    else{x1=left;y1=top;x2=right;y2=bottom;}
    const gradient=ctx.createLinearGradient(x1,y1,x2,y2);gradient.addColorStop(0,start);gradient.addColorStop(1,end);return gradient;
  }
  function getFillImage(dataUrl){
    if(!dataUrl)return null;
    let entry=fillImageCache.get(dataUrl);
    if(entry)return entry;
    const img=new Image();
    img.onload=()=>{clearLayerBitmapCache();renderStage();};
    img.src=dataUrl;
    fillImageCache.set(dataUrl,img);
    return img;
  }
  function drawStroke(ctx,stroke){
    if(!stroke)return;
    if(stroke.tool==="fill"&&stroke.fillImageDataUrl&&stroke.fillBounds){
      const img=getFillImage(stroke.fillImageDataUrl);
      if(img&&(!("complete" in img)||img.complete)){
        ctx.save();
        if(stroke.respectAlphaLock)ctx.globalCompositeOperation="source-atop";
        const b=stroke.fillBounds;
        if(stroke.rotationDeg){
          const cx=b.x+b.w/2,cy=b.y+b.h/2;
          ctx.translate(cx,cy);ctx.rotate(stroke.rotationDeg*Math.PI/180);
          ctx.drawImage(img,-b.w/2,-b.h/2,b.w,b.h);
        }else ctx.drawImage(img,b.x,b.y,b.w,b.h);
        ctx.restore();
      }
      return;
    }
    if(!stroke.points||!stroke.points.length)return;
    if(stroke.tool==="text"&&stroke.text){
      const pts=stroke.points,fs=Math.max(10,Math.min(180,stroke.fontSize||28));
      ctx.save();
      if(stroke.respectAlphaLock)ctx.globalCompositeOperation="source-atop";
      if(Number.isFinite(stroke.opacity))ctx.globalAlpha*=Math.max(0.05,Math.min(1,stroke.opacity));
      ctx.font=resolveFontCss(stroke.fontFamily||"sans",stroke.fontWeight||"700",fs);
      ctx.fillStyle=stroke.color||"#202832";
      const lines=String(stroke.text).split("\n");
      const lineH=fs*1.2;
      if(pts.length>=2){
        const cx=(pts[0].x+pts[1].x)/2,cy=(pts[0].y+pts[1].y)/2;
        ctx.translate(cx,cy);
        if(stroke.rotationDeg)ctx.rotate(stroke.rotationDeg*Math.PI/180);
        ctx.textAlign="center";ctx.textBaseline="middle";
        const startY=-((lines.length-1)*lineH)/2;
        lines.forEach((line,li)=>ctx.fillText(line,0,startY+li*lineH));
      }else{
        ctx.textBaseline="alphabetic";
        lines.forEach((line,li)=>ctx.fillText(line,pts[0].x,pts[0].y+li*lineH));
      }
      ctx.restore();
      return;
    }
    const brush=stroke.brushStyle||"pencil";
    ctx.save();
    if(stroke.tool==="eraser"){
      ctx.globalCompositeOperation="destination-out";
      if(stroke.softness>0){
        const blurPx=Math.max(0.5,(stroke.size||5)*stroke.softness*0.32);
        ctx.filter=`blur(${blurPx.toFixed(1)}px)`;
      }
    }else if(stroke.respectAlphaLock)ctx.globalCompositeOperation="source-atop";
    if(Number.isFinite(stroke.opacity))ctx.globalAlpha*=Math.max(0.05,Math.min(1,stroke.opacity));
    ctx.lineCap=brush==="marker"||brush==="calligraphy"?"square":"round";ctx.lineJoin="round";ctx.lineWidth=stroke.size||5;ctx.strokeStyle=stroke.color||"#202832";ctx.fillStyle=stroke.color||"#202832";
    if(brush==="marker"&&stroke.tool==="pencil")ctx.globalAlpha*=0.38;
    const pts=stroke.points;
    if(stroke.tool==="rectangle"||stroke.tool==="ellipse"){
      const a=pts[0],b=pts[pts.length-1];ctx.beginPath();
      if(stroke.tool==="rectangle")ctx.rect(a.x,a.y,b.x-a.x,b.y-a.y);
      else ctx.ellipse((a.x+b.x)/2,(a.y+b.y)/2,Math.abs(b.x-a.x)/2,Math.abs(b.y-a.y)/2,0,0,Math.PI*2);
      if(stroke.filled){ctx.fillStyle=makeShapeFill(ctx,stroke,a,b);ctx.fill();}ctx.stroke();
    }
    else if(stroke.tool==="line"){ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);ctx.lineTo(pts[pts.length-1].x,pts[pts.length-1].y);ctx.stroke();}
    else if(pts.length===1){const p=pts[0],pressure=Number.isFinite(p.pressure)?p.pressure:.5;const factor=brush==="marker"?1.2:brush==="ink"?(0.55+pressure*0.9):(0.3+pressure*1.4);ctx.beginPath();ctx.arc(p.x,p.y,Math.max(.5,(stroke.size||5)*factor/2),0,Math.PI*2);ctx.fill();}
    else{
      const base=stroke.size||5;
      if(brush==="smudge"&&stroke.tool==="pencil"){
        const r=Math.max(3,Math.round(base*1.4));
        const canW=ctx.canvas?.width||W,canH=ctx.canvas?.height||H;
        for(let i=1;i<pts.length;i++){
          const a=pts[i-1],b=pts[i],dist=Math.max(1,Math.hypot(b.x-a.x,b.y-a.y));
          const steps=Math.min(24,Math.max(1,Math.ceil(dist/Math.max(1.5,r*0.35))));
          for(let s=1;s<=steps;s++){
            const t=s/steps,cx=a.x+(b.x-a.x)*t,cy=a.y+(b.y-a.y)*t;
            const prevT=Math.max(0,t-0.35);
            const sx=Math.max(0,Math.min(canW-r*2,a.x+(b.x-a.x)*prevT-r));
            const sy=Math.max(0,Math.min(canH-r*2,a.y+(b.y-a.y)*prevT-r));
            ctx.save();
            ctx.globalAlpha*=0.58;
            ctx.beginPath();
            ctx.arc(cx,cy,r,0,Math.PI*2);
            ctx.clip();
            try{
              ctx.drawImage(ctx.canvas,sx,sy,r*2,r*2,cx-r,cy-r,r*2,r*2);
            }catch(_){}
            ctx.restore();
          }
        }
      }else if(brush==="airbrush"&&stroke.tool==="pencil"){
        const radius=Math.max(4,base*1.5);
        for(let i=0;i<pts.length;i++){
          const p=pts[i];
          const grad=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,radius);
          grad.addColorStop(0,stroke.color||"#202832");
          grad.addColorStop(1,"transparent");
          ctx.save();ctx.globalAlpha*=0.18;ctx.fillStyle=grad;ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2);ctx.fill();ctx.restore();
        }
      }else if(brush==="charcoal"&&stroke.tool==="pencil"){
        for(let i=1;i<pts.length;i++){
          const a=pts[i-1],b=pts[i],dist=Math.max(1,Math.hypot(b.x-a.x,b.y-a.y));
          const steps=Math.min(18,Math.max(1,Math.ceil(dist/3)));
          for(let s=0;s<steps;s++){
            const t=s/steps,cx=a.x+(b.x-a.x)*t,cy=a.y+(b.y-a.y)*t;
            for(let d=0;d<4;d++){
              const seed=Math.sin(i*17.3+s*9.1+d*31.7)*43758.5453;
              const rx=((seed-Math.floor(seed))-0.5)*base*1.1;
              const ry=((Math.sin(seed)-Math.floor(Math.sin(seed)))-0.5)*base*1.1;
              ctx.save();ctx.globalAlpha*=0.32;ctx.beginPath();ctx.arc(cx+rx,cy+ry,Math.max(0.8,base*0.28),0,Math.PI*2);ctx.fill();ctx.restore();
            }
          }
        }
      }else if(brush==="calligraphy"&&stroke.tool==="pencil"){
        const nibAngle=-Math.PI/5,hw=base*0.95,hh=Math.max(1.5,base*0.28);
        for(let i=1;i<pts.length;i++){
          const a=pts[i-1],b=pts[i],steps=Math.min(20,Math.max(2,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/2)));
          for(let s=0;s<=steps;s++){
            const t=s/steps,cx=a.x+(b.x-a.x)*t,cy=a.y+(b.y-a.y)*t;
            ctx.save();ctx.translate(cx,cy);ctx.rotate(nibAngle);ctx.fillRect(-hw,-hh,hw*2,hh*2);ctx.restore();
          }
        }
      }else if(brush==="marker"&&stroke.tool==="pencil"){
        ctx.lineWidth=base*2.2;
        ctx.beginPath();
        ctx.moveTo(pts[0].x,pts[0].y);
        if(pts.length===2){ctx.lineTo(pts[1].x,pts[1].y);}
        else{
          for(let i=1;i<pts.length-1;i++){const current=pts[i],next=pts[i+1];ctx.quadraticCurveTo(current.x,current.y,(current.x+next.x)/2,(current.y+next.y)/2);}
          const last=pts[pts.length-1],control=pts[pts.length-2];
          ctx.quadraticCurveTo(control.x,control.y,last.x,last.y);
        }
        ctx.stroke();
      }else{
        const drawSegment=(start,control,end,pressure)=>{
          const p=Math.max(.05,Math.min(1,pressure));
          ctx.lineWidth=brush==="marker"?base*2.2:brush==="ink"?base*(0.55+p*0.9):base*(.3+p*1.4);
          ctx.beginPath();ctx.moveTo(start.x,start.y);ctx.quadraticCurveTo(control.x,control.y,end.x,end.y);ctx.stroke();
        };
        if(pts.length===2){const pressure=((pts[0].pressure??.5)+(pts[1].pressure??.5))/2;drawSegment(pts[0],pts[0],pts[1],pressure);}
        else{let start=pts[0];for(let i=1;i<pts.length-1;i++){const current=pts[i],next=pts[i+1],end={x:(current.x+next.x)/2,y:(current.y+next.y)/2};const pressure=((pts[i-1].pressure??.5)+(current.pressure??.5)+(next.pressure??.5))/3;drawSegment(start,current,end,pressure);start=end;}const last=pts[pts.length-1],control=pts[pts.length-2],pressure=((control.pressure??.5)+(last.pressure??.5))/2;drawSegment(start,control,last,pressure);}
      }
    }
    ctx.restore();
  }
  function ensureScratchSurface(refName){
    let surface=refName==="eraser"?eraserPreviewSurface:refName==="onion"?onionTintSurface:refName==="clip"?clipScratchSurface:sampleCanvasSurface;
    if(!surface){
      const canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;
      const context=canvas.getContext("2d");
      surface={canvas,context};
      if(refName==="eraser")eraserPreviewSurface=surface;
      else if(refName==="onion")onionTintSurface=surface;
      else if(refName==="clip")clipScratchSurface=surface;
      else sampleCanvasSurface=surface;
    }
    return surface;
  }
  function groupForLayer(layer){return layer.groupId?project.groups.find(g=>g.id===layer.groupId):null;}
  function isGroupVisible(group){
    let cur=group;const seen=new Set();
    while(cur&&!seen.has(cur.id)){if(cur.visible===false)return false;seen.add(cur.id);cur=cur.parentId?project.groups.find(g=>g.id===cur.parentId):null;}
    return true;
  }
  function buildLayerFilter(layer){
    const blur=layer?.fx?.blurPx||0,bright=layer?.fx?.brightness??100;
    const parts=[];
    if(blur>0)parts.push(`blur(${blur}px)`);
    if(bright!==100)parts.push(`brightness(${bright}%)`);
    return parts.length?parts.join(" "):"none";
  }
  function applyLayerGroupTransforms(ctx,layer,frameIndex){
    const chain=[],seen=new Set();
    let group=groupForLayer(layer);
    while(group&&!seen.has(group.id)){
      chain.push(group);
      seen.add(group.id);
      group=group.parentId?project.groups.find(item=>item.id===group.parentId):null;
    }
    chain.reverse();
    for(const item of chain){
      const transform=interpolateGroupTransformAt(project.frames,item.id,frameIndex,item.transform);
      const cx=W/2,cy=H/2;
      ctx.translate(cx+transform.x,cy+transform.y);
      ctx.rotate((transform.rotationDeg||0)*Math.PI/180);
      ctx.scale(transform.scaleX||1,transform.scaleY||1);
      ctx.translate(-cx,-cy);
    }
  }
  // Reference images are deliberately not part of drawFrameInto: PNG/WebM exports contain artwork only.
  function drawFrameInto(ctx,index,alpha=1,includeBackground=true,applyCamera=false,showRigHandles=false,ignoreSolo=false,includeRig=true){
    if(index<0||index>=project.frames.length)return;
    const frame=project.frames[index];
    const cam=(applyCamera&&cameraPreviewEnabled)?interpolateCameraAt(project.frames,index):{x:0,y:0,zoom:1,rotationDeg:0};
    ctx.save();
    if(includeBackground){ctx.save();ctx.globalAlpha=alpha;ctx.fillStyle=project.canvas.background||"#ffffff";ctx.fillRect(0,0,W,H);ctx.restore();}
    const hasCam=Math.abs(cam.x)>0.01||Math.abs(cam.y)>0.01||Math.abs(cam.zoom-1)>0.001||Math.abs(cam.rotationDeg)>0.01;
    let lastBaseBitmap=null;
    const totalLayers=frame.layers.length;
    const soloActive=!ignoreSolo&&Boolean(soloLayerId)&&frame.layers.some(l=>l.id===soloLayerId);
    frame.layers.forEach((layer,layerIdx)=>{
      const group=groupForLayer(layer);
      if(soloActive){if(layer.id!==soloLayerId)return;}
      else if(!layer.visible||layer.opacity<=0||(group&&!isGroupVisible(group)))return;
      let bitmap=getLayerBitmap(layer);
      if(activeEraserPreview&&layer===activeEraserPreview.layer&&activeEraserPreview.stroke){
        const surf=ensureScratchSurface("eraser");
        surf.context.clearRect(0,0,W,H);surf.context.drawImage(bitmap,0,0);
        drawStroke(surf.context,activeEraserPreview.stroke);
        if(activeEraserPreview.mirror)drawStroke(surf.context,activeEraserPreview.mirror);
        bitmap=surf.canvas;
      }
      if(layer.clipToBelow&&lastBaseBitmap&&!soloActive){
        const clipSurf=ensureScratchSurface("clip");
        clipSurf.context.save();
        clipSurf.context.globalCompositeOperation="source-over";
        clipSurf.context.clearRect(0,0,W,H);
        clipSurf.context.drawImage(bitmap,0,0);
        clipSurf.context.globalCompositeOperation="destination-in";
        clipSurf.context.drawImage(lastBaseBitmap,0,0);
        clipSurf.context.restore();
        bitmap=clipSurf.canvas;
      }else{
        lastBaseBitmap=bitmap;
      }
      ctx.save();
      if(hasCam){
        const parallax=totalLayers>1?(0.65+(layerIdx/(totalLayers-1))*0.5):1;
        ctx.translate(W/2,H/2);
        ctx.scale(cam.zoom,cam.zoom);
        ctx.rotate((cam.rotationDeg||0)*Math.PI/180);
        ctx.translate(-W/2-cam.x*parallax,-H/2-cam.y*parallax);
      }
      applyLayerGroupTransforms(ctx,layer,index);
      ctx.globalAlpha=alpha*(soloActive?1:layer.opacity);
      ctx.globalCompositeOperation=layer.blendMode||"source-over";
      const filt=buildLayerFilter(layer);
      if(filt!=="none")ctx.filter=filt;
      ctx.drawImage(bitmap,0,0);
      ctx.restore();
    });
    if(includeRig&&frame.rig&&frame.rig.enabled){
      ctx.save();
      if(hasCam){
        ctx.translate(W/2,H/2);
        ctx.scale(cam.zoom,cam.zoom);
        ctx.rotate((cam.rotationDeg||0)*Math.PI/180);
        ctx.translate(-W/2-cam.x,-H/2-cam.y);
      }
      const prevHipX=index>0&&project.frames[index-1]?.rig?.enabled?project.frames[index-1].rig.hipX:undefined;
      drawRigPose(ctx,frame.rig,{showHandles:showRigHandles,activeHandleId:activeRigDrag?.handleId||null,prevHipX,viseme:frame.viseme||"rest"});
      ctx.restore();
    }
    ctx.restore();
  }
  function recordSwatch(hex){
    if(typeof hex!=="string"||!/^#[0-9a-f]{6}$/i.test(hex))return;
    const norm=hex.toLowerCase();
    recentSwatches=[norm,...recentSwatches.filter(c=>c!==norm)].slice(0,8);
    renderSwatches();
  }
  function renderSwatches(){
    const box=$("colorSwatches");if(!box)return;box.innerHTML="";
    const current=($("colorInput")?.value||"#202832").toLowerCase();
    for(const hex of recentSwatches){
      const btn=document.createElement("button");btn.type="button";btn.className="swatch"+(hex===current?" active":"");
      btn.style.background=hex;btn.title=`${hex} (Shift-click for shape fill)`;btn.setAttribute("aria-label",`Colour swatch ${hex}`);
      btn.onclick=e=>{
        if(e.shiftKey){$("shapeFillColor").value=hex;toast(`Fill colour set to ${hex}`);}
        else{$("colorInput").value=hex;if(typeof syncHsvFromColor==="function")syncHsvFromColor();renderSwatches();renderBrushPreview();toast(`Brush colour set to ${hex}`);}
      };
      box.append(btn);
    }
  }
  function sampleColorAt(point,forFill=false){
    const surf=ensureScratchSurface("sample");
    surf.context.clearRect(0,0,W,H);
    drawFrameInto(surf.context,currentFrame,1,true);
    const px=Math.max(0,Math.min(W-1,Math.floor(point.x)));
    const py=Math.max(0,Math.min(H-1,Math.floor(point.y)));
    const data=surf.context.getImageData(px,py,1,1).data;
    const hex=rgbToHex(data[0],data[1],data[2]);
    if(forFill){$("shapeFillColor").value=hex;toast(`Sampled fill colour ${hex}`);}
    else{$("colorInput").value=hex;if(typeof syncHsvFromColor==="function")syncHsvFromColor();recordSwatch(hex);toast(`Sampled colour ${hex}`);}
    return hex;
  }
  function drawTintedFrameInto(ctx,index,alpha,tintColor,includeRig=true){
    if(index<0||index>=project.frames.length)return;
    const surf=ensureScratchSurface("onion");
    const tCtx=surf.context;
    tCtx.save();tCtx.globalCompositeOperation="source-over";tCtx.clearRect(0,0,W,H);
    drawFrameInto(tCtx,index,1,false,false,false,false,includeRig);
    tCtx.globalCompositeOperation="source-in";tCtx.fillStyle=tintColor;tCtx.fillRect(0,0,W,H);
    tCtx.restore();
    ctx.save();ctx.globalAlpha=alpha;ctx.drawImage(surf.canvas,0,0);ctx.restore();
  }
  function mirrorStroke(stroke,mode){
    if(!stroke||!mode)return null;
    const copy=clone(stroke);
    copy.points=(copy.points||[]).map(pt=>({...pt,x:mode===1?W-pt.x:pt.x,y:mode===2?H-pt.y:pt.y}));
    return copy;
  }
  function renderBrushPreview(){
    const canvas=$("brushPreviewCanvas");if(!canvas||!canvas.getContext)return;
    const ctx=canvas.getContext("2d");if(!ctx)return;
    const pw=canvas.width||234,ph=canvas.height||48;
    ctx.clearRect(0,0,pw,ph);
    ctx.fillStyle=project?.canvas?.background||"#ffffff";
    ctx.fillRect(0,0,pw,ph);
    const size=Math.max(1,Math.min(28,Number($("sizeInput")?.value||5)));
    const opacity=Math.max(0.1,Math.min(1,Number($("brushOpacityInput")?.value||100)/100));
    const preset=$("brushPreset")?.value||"pencil";
    const color=$("colorInput")?.value||"#202832";
    if(preset==="smudge"){
      ctx.fillStyle="#3b9ae1";ctx.fillRect(40,10,34,28);
      ctx.fillStyle="#f4b768";ctx.fillRect(86,10,34,28);
      ctx.fillStyle="#e05a6d";ctx.fillRect(132,10,34,28);
    }
    const pts=[];
    for(let i=0;i<=18;i++){
      const t=i/18,x=18+t*(pw-36),y=ph/2+Math.sin(t*Math.PI*2)*12;
      const p=preset==="marker"?0.5:0.25+0.65*Math.sin(t*Math.PI);
      pts.push({x,y,pressure:p});
    }
    drawStroke(ctx,{tool:"pencil",brushStyle:preset,color,size,opacity,points:pts});
  }
  function drawStageGrid(ctx){
    if(gridMode){
      ctx.save();
      if(gridMode===1){
        ctx.strokeStyle="rgba(60, 115, 168, 0.24)";ctx.lineWidth=1;
        for(const x of [W/3,W*2/3]){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
        for(const y of [H/3,H*2/3]){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
        ctx.strokeStyle="rgba(24, 169, 144, 0.35)";ctx.setLineDash([4,4]);
        ctx.beginPath();ctx.moveTo(W/2,0);ctx.lineTo(W/2,H);ctx.moveTo(0,H/2);ctx.lineTo(W,H/2);ctx.stroke();
      }else if(gridMode===2){
        ctx.strokeStyle="rgba(80, 96, 118, 0.16)";ctx.lineWidth=1;
        for(let x=48;x<W;x+=48){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
        for(let y=48;y<H;y+=48){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
      }else if(gridMode===3){
        ctx.lineWidth=1.2;ctx.setLineDash([7,5]);
        ctx.strokeStyle="rgba(59, 154, 225, 0.55)";
        ctx.strokeRect(W*0.05,H*0.05,W*0.9,H*0.9);
        ctx.strokeStyle="rgba(244, 183, 104, 0.65)";
        ctx.strokeRect(W*0.1,H*0.1,W*0.8,H*0.8);
        ctx.setLineDash([]);ctx.font="600 10px sans-serif";
        const drawGuideLabel=(label,x,y,color)=>{
          ctx.fillStyle=color;
          if(!viewFlipped){ctx.fillText(label,x,y);return;}
          ctx.save();ctx.translate(W-x,y);ctx.scale(-1,1);ctx.fillText(label,0,0);ctx.restore();
        };
        drawGuideLabel("ACTION SAFE 90%",W*0.05+6,H*0.05+13,"rgba(59, 154, 225, 0.78)");
        drawGuideLabel("TITLE SAFE 80%",W*0.1+6,H*0.1+13,"rgba(244, 183, 104, 0.85)");
      }
      ctx.restore();
    }
    if(symmetryMode){
      ctx.save();ctx.strokeStyle="rgba(34, 198, 168, 0.62)";ctx.lineWidth=1.5;ctx.setLineDash([6,4]);ctx.beginPath();
      if(symmetryMode===1){ctx.moveTo(W/2,0);ctx.lineTo(W/2,H);}
      else{ctx.moveTo(0,H/2);ctx.lineTo(W,H/2);}
      ctx.stroke();ctx.restore();
    }
  }
  function renderStage(){
    const renderStarted=performance.now();
    stageCtx.clearRect(0,0,W,H);stageCtx.fillStyle=project.canvas.background||"#ffffff";stageCtx.fillRect(0,0,W,H);
    drawReferenceImages(stageCtx);
    if(onion&&!playing){
      const ghosts=getOnionComparisonFrames(currentFrame,project.frames.length,onionBefore,onionAfter,onionOpacity);
      for(const ghost of ghosts)drawTintedFrameInto(stageCtx,ghost.frameIndex,ghost.opacity,ghost.tint,onionRigGhost);
    }
    activeEraserPreview=activeStroke&&activeStroke.tool==="eraser"?{layer:layerNow(),stroke:activeStroke,mirror:symmetryMode?mirrorStroke(activeStroke,symmetryMode):null}:null;
    try{drawFrameInto(stageCtx,currentFrame,1,false,true,activeTool==="rig"&&!playing);}finally{activeEraserPreview=null;}

    drawStageGrid(stageCtx);
    const selectedRef=selectedReference();
    if(selectedRef&&activeTool==="reference"){
      stageCtx.save();stageCtx.strokeStyle="#e6a75c";stageCtx.lineWidth=2;stageCtx.setLineDash([7,4]);
      stageCtx.strokeRect(selectedRef.x,selectedRef.y,selectedRef.width,selectedRef.height);
      stageCtx.setLineDash([]);stageCtx.fillStyle="#e6a75c";
      stageCtx.fillRect(selectedRef.x+selectedRef.width-5,selectedRef.y+selectedRef.height-5,10,10);
      stageCtx.restore();
    }
    if(activeStroke&&activeStroke.points.length){
      stageCtx.save();
      if(activeStroke.tool==="eraser"){
        const p=activeStroke.points[activeStroke.points.length-1];
        stageCtx.strokeStyle="#d36e77";stageCtx.lineWidth=1.5;stageCtx.setLineDash([4,3]);
        stageCtx.beginPath();stageCtx.arc(p.x,p.y,activeStroke.size/2,0,Math.PI*2);stageCtx.stroke();
      }else{
        const layer=layerNow();
        if(layer&&Number.isFinite(layer.opacity))stageCtx.globalAlpha*=layer.opacity;
        drawStroke(stageCtx,activeStroke);
        if(symmetryMode){const mirrored=mirrorStroke(activeStroke,symmetryMode);if(mirrored)drawStroke(stageCtx,mirrored);}
      }
      stageCtx.restore();
    }else if(hoverPoint&&!playing&&(activeTool==="pencil"||activeTool==="eraser")){
      const size=Number($("sizeInput")?.value||5);
      const radius=Math.max(1.5,activeTool==="pencil"&&$("brushPreset")?.value==="marker"?size*1.1:size/2);
      stageCtx.save();stageCtx.strokeStyle=activeTool==="eraser"?"rgba(211,110,119,0.85)":"rgba(32,40,50,0.45)";
      stageCtx.lineWidth=1;stageCtx.beginPath();stageCtx.arc(hoverPoint.x,hoverPoint.y,radius,0,Math.PI*2);stageCtx.stroke();stageCtx.restore();
    }
    const invZoom=Math.max(1,100/Math.max(25,zoom));
    if(rulerGuide.mode!=="off"&&!playing){
      const rad=(rulerGuide.angleDeg||0)*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
      stageCtx.save();
      const traceRuler=()=>{
        stageCtx.beginPath();
        if(rulerGuide.mode==="line"){
          stageCtx.moveTo(rulerGuide.cx-cos*1600,rulerGuide.cy-sin*1600);
          stageCtx.lineTo(rulerGuide.cx+cos*1600,rulerGuide.cy+sin*1600);
        }else{
          stageCtx.ellipse(rulerGuide.cx,rulerGuide.cy,Math.max(12,rulerGuide.rx),Math.max(12,rulerGuide.ry),rad,0,Math.PI*2);
        }
      };
      stageCtx.strokeStyle="rgba(15,23,42,0.42)";stageCtx.lineWidth=3.2*invZoom;stageCtx.setLineDash([8*invZoom,6*invZoom]);traceRuler();stageCtx.stroke();
      stageCtx.strokeStyle="#14b8a6";stageCtx.lineWidth=1.8*invZoom;traceRuler();stageCtx.stroke();
      stageCtx.setLineDash([]);stageCtx.fillStyle="#14b8a6";stageCtx.strokeStyle="#0f172a";stageCtx.lineWidth=1.5*invZoom;
      const handles=rulerGuide.mode==="line"
        ? [{x:rulerGuide.cx,y:rulerGuide.cy,r:6.5*invZoom},{x:rulerGuide.cx+cos*140,y:rulerGuide.cy+sin*140,r:5.2*invZoom},{x:rulerGuide.cx-cos*140,y:rulerGuide.cy-sin*140,r:5.2*invZoom}]
        : [{x:rulerGuide.cx,y:rulerGuide.cy,r:6.5*invZoom},{x:rulerGuide.cx+cos*rulerGuide.rx,y:rulerGuide.cy+sin*rulerGuide.rx,r:5.2*invZoom},{x:rulerGuide.cx-sin*rulerGuide.ry,y:rulerGuide.cy+cos*rulerGuide.ry,r:5.2*invZoom}];
      for(const h of handles){
        stageCtx.beginPath();stageCtx.arc(h.x,h.y,h.r,0,Math.PI*2);stageCtx.fill();stageCtx.stroke();
      }
      stageCtx.restore();
    }
    if((activeTool==="select"||activeTool==="lasso")&&selectedStrokeIndices.length){
      const layer=layerNow(),box=selectionBounds(layer,selectedStrokeIndices);
      if(box){
        const cx=box.x+box.w/2,cy=box.y+box.h/2,rotY=box.y-22*invZoom,hs=4.5*invZoom;
        stageCtx.save();stageCtx.strokeStyle="#14b8a6";stageCtx.lineWidth=1.6*invZoom;stageCtx.setLineDash([6*invZoom,4*invZoom]);
        stageCtx.strokeRect(box.x,box.y,box.w,box.h);stageCtx.setLineDash([]);
        stageCtx.beginPath();stageCtx.moveTo(cx,box.y);stageCtx.lineTo(cx,rotY);stageCtx.stroke();
        stageCtx.fillStyle="#14b8a6";stageCtx.strokeStyle="#0f172a";stageCtx.lineWidth=1.4*invZoom;
        for(const p of [{x:box.x,y:box.y},{x:box.x+box.w,y:box.y},{x:box.x,y:box.y+box.h},{x:box.x+box.w,y:box.y+box.h}]){
          stageCtx.fillRect(p.x-hs,p.y-hs,hs*2,hs*2);stageCtx.strokeRect(p.x-hs,p.y-hs,hs*2,hs*2);
        }
        stageCtx.strokeStyle="#ffffff";stageCtx.lineWidth=1.6*invZoom;
        stageCtx.beginPath();stageCtx.arc(cx,rotY,5.5*invZoom,0,Math.PI*2);stageCtx.fill();stageCtx.stroke();
        stageCtx.strokeStyle="rgba(20,184,166,0.7)";stageCtx.beginPath();stageCtx.moveTo(cx-6*invZoom,cy);stageCtx.lineTo(cx+6*invZoom,cy);stageCtx.moveTo(cx,cy-6*invZoom);stageCtx.lineTo(cx,cy+6*invZoom);stageCtx.stroke();
        stageCtx.restore();
      }
    }
    if(lassoPoints&&lassoPoints.length>1){
      stageCtx.save();stageCtx.strokeStyle="#e6a75c";stageCtx.lineWidth=1.5;stageCtx.setLineDash([5,4]);
      stageCtx.beginPath();stageCtx.moveTo(lassoPoints[0].x,lassoPoints[0].y);
      for(const p of lassoPoints.slice(1))stageCtx.lineTo(p.x,p.y);
      stageCtx.stroke();stageCtx.restore();
    }
    for(const peer of collabPeers){
      if(!peer||peer.clientId===collabClientId||!peer.cursor||peer.cursor.frame!==currentFrame)continue;
      stageCtx.save();
      stageCtx.fillStyle=peer.color||"#52e2be";
      stageCtx.beginPath();stageCtx.arc(peer.cursor.x,peer.cursor.y,5,0,Math.PI*2);stageCtx.fill();
      stageCtx.font="600 11px sans-serif";
      stageCtx.fillText(peer.name||"Peer",peer.cursor.x+9,peer.cursor.y+4);
      stageCtx.restore();
    }
    perf.lastRenderMs=performance.now()-renderStarted;perf.renders++;perf.totalRenderMs+=perf.lastRenderMs;perf.maxRenderMs=Math.max(perf.maxRenderMs,perf.lastRenderMs);
  }
  function thumbForFrame(frameIndex,canvas){const frame=project.frames[frameIndex];if(!frame)return;const bitmap=getFrameThumbnail(frame);const ctx=canvas.getContext("2d");ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);}
  function ensureFrameThumbObserver(){if(frameThumbObserver||typeof IntersectionObserver==="undefined")return;frameThumbObserver=new IntersectionObserver(entries=>{for(const entry of entries){if(!entry.isIntersecting)continue;const canvas=entry.target;if(!canvas.isConnected){frameThumbObserver.unobserve(canvas);continue;}const index=Number(canvas.dataset.frameIndex);thumbForFrame(index,canvas);canvas.dataset.rendered="true";frameThumbObserver.unobserve(canvas);}},{root:$("framesStrip"),rootMargin:"180px 240px",threshold:0.01});}
  function updateSingleFrameHold(index,delta){
    if(playing)stopPlayback();
    const frame=project.frames[index];if(!frame)return;
    const next=Math.max(1,Math.min(48,(frame.duration||1)+delta));
    if(next===(frame.duration||1))return;
    snapshot();frame.duration=next;markDirty(false,false);renderFramesStrip();renderMeta();
  }
  function updateLoopButtons(){
    const hasRange=loopStart!==null||loopEnd!==null;
    const range=clampLoopRange(loopStart,loopEnd,project.frames.length);
    if($("loopResetBtn"))$("loopResetBtn").classList.toggle("hidden",!hasRange);
    if($("loopInBtn")){$("loopInBtn").classList.toggle("toggle-on",loopStart!==null);$("loopInBtn").textContent=loopStart!==null?`[ In ${range.start+1}`:"[ In";}
    if($("loopOutBtn")){$("loopOutBtn").classList.toggle("toggle-on",loopEnd!==null);$("loopOutBtn").textContent=loopEnd!==null?`Out ${range.end+1} ]`:"Out ]";}
  }
  function timelineFrameWidth(frame){return Math.max(84,Math.min(132,Math.round(78+Math.max(1,frame.duration||1)*1.1)));}
  function renderFramesStrip(){
    normalizeFrameSelection();
    const strip=$("framesStrip");
    const previousScrollLeft=strip.scrollLeft,previousScrollTop=strip.scrollTop;
    if(frameThumbObserver)frameThumbObserver.disconnect();
    strip.innerHTML="";
    ensureFrameThumbObserver();
    const layers=project.frames[currentFrame].layers.slice().reverse();
    const widths=project.frames.map(timelineFrameWidth);
    const columns=widths.map(width=>width+"px").join(" ");
    strip.setAttribute("role","grid");
    strip.setAttribute("aria-rowcount",String(layers.length+1+(project.audioTracks||[]).length));
    strip.setAttribute("aria-colcount",String(project.frames.length+1));

    const hasLoopRange=loopStart!==null||loopEnd!==null;
    const loopRange=clampLoopRange(loopStart,loopEnd,project.frames.length);
    const rulerRow=document.createElement("div");
    rulerRow.className="timeline-ruler-row";
    rulerRow.setAttribute("role","row");
    const rulerLabel=document.createElement("div");
    rulerLabel.className="timeline-axis-label";
    rulerLabel.setAttribute("role","rowheader");
    const rulerTitle=document.createElement("span");
    rulerTitle.textContent="FRAMES";
    const rulerNote=document.createElement("small");
    rulerNote.textContent="Holds scale each column";
    rulerLabel.append(rulerTitle,rulerNote);
    const rulerCells=document.createElement("div");
    rulerCells.className="frame-ruler-cells";
    rulerCells.style.gridTemplateColumns=columns;
    rulerRow.append(rulerLabel,rulerCells);
    strip.append(rulerRow);

    project.frames.forEach((frame,i)=>{
      const card=document.createElement("div");
      card.setAttribute("role","group");
      card.className="frame-card"+(i===currentFrame?" selected":"")+(selectedFrameIndices.has(i)?" multi-selected":"")+(hasLoopRange&&i>=loopRange.start&&i<=loopRange.end?" in-loop":"");
      card.title="Frame "+(i+1)+" · Shift-click range · Ctrl/⌘-click toggle";
      card.setAttribute("aria-label","Frame "+(i+1));
      card.draggable=!playing;
      card.dataset.frameIndex=String(i);

      const thumb=document.createElement("canvas");
      thumb.width=FRAME_THUMB_WIDTH;
      thumb.height=FRAME_THUMB_HEIGHT;
      thumb.dataset.frameIndex=String(i);
      const selectButton=document.createElement("button");
      selectButton.type="button";
      selectButton.className="frame-select";
      selectButton.setAttribute("aria-label","Select frame "+(i+1));
      selectButton.setAttribute("aria-current",String(i===currentFrame));
      selectButton.setAttribute("aria-pressed",String(selectedFrameIndices.has(i)));
      selectButton.tabIndex=i===currentFrame?0:-1;
      selectButton.title="Select frame "+(i+1);
      selectButton.append(thumb);
      const num=document.createElement("div");
      num.className="frame-num";
      const number=document.createElement("span");
      number.textContent=String(i+1).padStart(2,"0");
      const holdPill=document.createElement("span");
      holdPill.className="frame-hold-pill";
      const holdMinus=document.createElement("button");
      holdMinus.type="button";
      holdMinus.textContent="−";
      holdMinus.title="Decrease frame hold";
      holdMinus.setAttribute("aria-label","Decrease frame "+(i+1)+" hold");
      holdMinus.onclick=event=>{event.stopPropagation();updateSingleFrameHold(i,-1);};
      const holdValue=document.createElement("span");
      holdValue.className="frame-duration";
      holdValue.textContent=(frame.duration||1)+"f";
      const holdPlus=document.createElement("button");
      holdPlus.type="button";
      holdPlus.textContent="+";
      holdPlus.title="Increase frame hold";
      holdPlus.setAttribute("aria-label","Increase frame "+(i+1)+" hold");
      holdPlus.onclick=event=>{event.stopPropagation();updateSingleFrameHold(i,1);};
      holdPill.append(holdMinus,holdValue,holdPlus);
      num.append(number,holdPill);
      card.append(selectButton,num);
      selectButton.onclick=event=>{selectFrameCard(Number(card.dataset.frameIndex),event);focusTimelineFrameCard(currentFrame);};
      card.addEventListener("dragstart",event=>{
        event.dataTransfer.effectAllowed="move";
        const dragIndices=selectedFrameIndices.has(i)?[...selectedFrameIndices].sort((a,b)=>a-b):[i];
        event.dataTransfer.setData("text/plain",dragIndices.join(","));
        card.classList.add("dragging");
      });
      card.addEventListener("dragend",()=>{
        card.classList.remove("dragging");
        strip.querySelectorAll(".frame-card.drag-over").forEach(element=>element.classList.remove("drag-over"));
      });
      card.addEventListener("dragover",event=>{event.preventDefault();event.dataTransfer.dropEffect="move";card.classList.add("drag-over");});
      card.addEventListener("dragleave",()=>card.classList.remove("drag-over"));
      card.addEventListener("drop",event=>{
        event.preventDefault();
        card.classList.remove("drag-over");
        const from=event.dataTransfer.getData("text/plain").split(",").map(Number).filter(Number.isInteger);
        const to=Number(card.dataset.frameIndex);
        if(from.length>1)moveFrameGroup(from,to);else moveFrame(from[0],to);
      });
      rulerCells.append(card);
      if(frameThumbObserver)frameThumbObserver.observe(thumb);else thumbForFrame(i,thumb);
    });

    layers.forEach((layer,trackIndex)=>{
      const row=document.createElement("div");
      row.className="timeline-track-row"+(layer.id===selectedLayerId?" active-layer":"");
      row.dataset.layerId=layer.id;
      row.dataset.trackIndex=String(trackIndex);
      row.setAttribute("role","row");
      const label=document.createElement("div");
      label.className="timeline-track-label"+(layer.id===selectedLayerId?" active":"");
      label.setAttribute("role","rowheader");
      const group=groupForLayer(layer);
      label.title=group?layer.name+" · "+group.name:layer.name;
      if(!layer.visible||(group&&!isGroupVisible(group)))row.classList.add("hidden-layer");

      const eye=document.createElement("button");
      eye.type="button";
      eye.className="timeline-track-control";
      eye.innerHTML=layer.visible?ICO_EYE_ON:ICO_EYE_OFF;
      eye.title=layer.visible?"Hide layer":"Show layer";
      eye.setAttribute("aria-label",layer.visible?"Hide "+layer.name:"Show "+layer.name);
      eye.setAttribute("aria-pressed",String(layer.visible));
      eye.onclick=event=>{
        event.stopPropagation();
        snapshot();
        const nextVisible=!layer.visible;
        for(const frame of project.frames){const target=frame.layers.find(item=>item.id===layer.id);if(target)target.visible=nextVisible;}
        markDirty(true);
        renderAll();
        focusTimelineTrackControl(layer.id,".timeline-track-control",0);
      };

      const lock=document.createElement("button");
      lock.type="button";
      lock.className="timeline-track-control";
      lock.innerHTML=layer.locked?ICO_LOCK:ICO_UNLOCK;
      lock.title=layer.locked?"Unlock layer":"Lock layer";
      lock.setAttribute("aria-label",layer.locked?"Unlock "+layer.name:"Lock "+layer.name);
      lock.setAttribute("aria-pressed",String(layer.locked));
      lock.onclick=event=>{
        event.stopPropagation();
        snapshot();
        const nextLocked=!layer.locked;
        for(const frame of project.frames){const target=frame.layers.find(item=>item.id===layer.id);if(target)target.locked=nextLocked;}
        markDirty();
        renderAll();
        focusTimelineTrackControl(layer.id,".timeline-track-control",1);
      };

      const name=document.createElement("button");
      name.type="button";
      name.className="timeline-track-name";
      name.textContent=layer.name;
      name.title="Select layer · rename it in the Inspector";
      name.onclick=()=>{
        selectedLayerId=layer.id;
        setSelection([]);
        renderAll();
        focusTimelineTrackControl(layer.id,".timeline-track-name");
      };

      const order=document.createElement("span");
      order.className="timeline-track-order-actions";
      const layerIndex=project.frames[currentFrame].layers.findIndex(item=>item.id===layer.id);
      const up=document.createElement("button");
      up.type="button";
      up.className="timeline-track-order";
      up.textContent="↑";
      up.title="Move "+layer.name+" up";
      up.setAttribute("aria-label",up.title);
      up.disabled=layerIndex===project.frames[currentFrame].layers.length-1;
      up.onclick=event=>{event.stopPropagation();moveLayer(layer.id,1);focusTimelineTrackControl(layer.id,".timeline-track-name");};
      const down=document.createElement("button");
      down.type="button";
      down.className="timeline-track-order";
      down.textContent="↓";
      down.title="Move "+layer.name+" down";
      down.setAttribute("aria-label",down.title);
      down.disabled=layerIndex===0;
      down.onclick=event=>{event.stopPropagation();moveLayer(layer.id,-1);focusTimelineTrackControl(layer.id,".timeline-track-name");};
      order.append(up,down);
      label.append(eye,lock,name,order);

      const cells=document.createElement("div");
      cells.className="timeline-track-cels"+(layer.id===selectedLayerId?" cel-track":"");
      cells.setAttribute("role","group");
      cells.setAttribute("aria-label",layer.name+" cels across frames");
      cells.style.gridTemplateColumns=columns;
      project.frames.forEach((frame,index)=>{
        const cel=frame.layers.find(item=>item.id===layer.id);
        const count=cel?.strokes?.length||0;
        const duration=frame.duration||1;
        const selected=selectedFrameIndices.has(index);
        const current=index===currentFrame;
        const cell=document.createElement("button");
        cell.type="button";
        cell.className="timeline-cel"+(count?" has-art":" empty")+(current?" current active":"")+(selected?" multi-selected":"");
        cell.dataset.frameIndex=String(index);
        cell.dataset.layerId=layer.id;
        cell.setAttribute("role","gridcell");
        cell.setAttribute("aria-current",String(current));
        cell.setAttribute("aria-pressed",String(selected));
        cell.tabIndex=current&&layer.id===selectedLayerId?0:-1;
        cell.textContent=count?"● "+count:"—";
        const labelBase=layer.name+", frame "+(index+1)+", "+duration+"-frame exposure, "+(count?count+" strokes":"empty cel");
        cell.dataset.labelBase=labelBase;
        const labelText=labelBase+(current?", current frame":"")+(selected?", selected":"");
        cell.setAttribute("aria-label",labelText);
        cell.title=labelText;
        cell.onclick=event=>{
          selectedLayerId=layer.id;
          selectFrameCard(index,event);
          focusTimelineCell(layer.id,currentFrame);
        };
        cells.append(cell);
      });
      row.append(label,cells);
      strip.append(row);
    });

    // Audio tracks belong in the frame timeline, not only in the floating Audio panel.
    const timelineSegments=[];
    let timelineFrameCursor=0,timelinePixelCursor=0;
    project.frames.forEach((frame,index)=>{
      const duration=Math.max(1,Math.round(frame.duration||1));
      const segmentWidth=widths[index]+4;
      timelineSegments.push({
        startFrame:timelineFrameCursor,
        endFrame:timelineFrameCursor+duration,
        startPx:timelinePixelCursor,
        endPx:timelinePixelCursor+segmentWidth,
        pxPerFrame:segmentWidth/duration
      });
      timelineFrameCursor+=duration;
      timelinePixelCursor+=segmentWidth;
    });
    const firstSegment=timelineSegments[0]||{startFrame:0,endFrame:1,startPx:0,endPx:88,pxPerFrame:88};
    const lastSegment=timelineSegments[timelineSegments.length-1]||firstSegment;
    const timelinePxForFrame=(frameOffset)=>{
      const frame=Number(frameOffset)||0;
      if(frame<firstSegment.startFrame)return firstSegment.startPx+(frame-firstSegment.startFrame)*firstSegment.pxPerFrame;
      for(const segment of timelineSegments){
        if(frame<=segment.endFrame)return segment.startPx+(frame-segment.startFrame)*segment.pxPerFrame;
      }
      return lastSegment.endPx+(frame-lastSegment.endFrame)*lastSegment.pxPerFrame;
    };
    const timelineFrameForPx=(pixelOffset)=>{
      const px=Number(pixelOffset)||0;
      if(px<firstSegment.startPx)return firstSegment.startFrame+(px-firstSegment.startPx)/firstSegment.pxPerFrame;
      for(const segment of timelineSegments){
        if(px<=segment.endPx)return segment.startFrame+(px-segment.startPx)/segment.pxPerFrame;
      }
      return lastSegment.endFrame+(px-lastSegment.endPx)/lastSegment.pxPerFrame;
    };
    const projectFrameLength=timelineFrameCursor;
    const audioTracks=project.audioTracks||[];
    const audioEnds=audioTracks.map(track=>{
      const trimStart=Math.max(0,Number(track.trimStartSec)||0);
      const trimEnd=Math.max(trimStart,Math.min(Number(track.durationSec)||0,Number(track.trimEndSec)||Number(track.durationSec)||0));
      return (Number(track.offsetFrames)||0)+Math.max(0,trimEnd-trimStart)*project.fps;
    });
    const audioTimelineEnd=Math.max(projectFrameLength,...audioEnds,0);
    const audioContentWidth=Math.max(140,Math.ceil(timelinePxForFrame(audioTimelineEnd+2))+12);
    audioTracks.forEach((track,trackIndex)=>{
      const row=document.createElement("div");
      row.className="timeline-audio-row"+(track.id===activeTrackId?" active-audio-track":"");
      row.dataset.audioTrackId=track.id;
      row.setAttribute("role","row");
      const label=document.createElement("div");
      label.className="timeline-audio-label"+(track.id===activeTrackId?" active":"");
      label.title=(track.name||"Audio "+(trackIndex+1))+" · Select track";
      const mute=document.createElement("button");
      mute.type="button";
      mute.className="timeline-audio-mute";
      mute.textContent=track.muted?"◌":"◖";
      mute.title=track.muted?"Unmute audio track":"Mute audio track";
      mute.setAttribute("aria-label",mute.title+" "+(track.name||"Audio track"));
      mute.setAttribute("aria-pressed",String(Boolean(track.muted)));
      mute.onclick=event=>{
        event.stopPropagation();
        snapshot();
        track.muted=!track.muted;
        activeTrackId=track.id;
        syncLegacyAudio();
        markDirty(false,false);
        drawAudioWaveform();
        renderFramesStrip();
      };
      const name=document.createElement("button");
      name.type="button";
      name.className="timeline-audio-name";
      name.textContent=track.name||"Audio "+(trackIndex+1);
      name.title="Select audio track · edit its timing in the Audio panel";
      name.onclick=()=>{
        activeTrackId=track.id;
        syncLoadedAudioBuffer();
        drawAudioWaveform();
        renderFramesStrip();
      };
      label.append(mute,name);
      const content=document.createElement("div");
      content.className="timeline-audio-content";
      content.style.width=Math.ceil(audioContentWidth)+"px";
      const playheadFrame=project.frames.slice(0,currentFrame).reduce((sum,frame)=>sum+Math.max(1,frame.duration||1),0);
      const playhead=document.createElement("span");
      playhead.className="timeline-audio-playhead";
      playhead.style.left=timelinePxForFrame(playheadFrame)+"px";
      content.append(playhead);

      const durationSec=Math.max(0,(Number(track.trimEndSec??track.durationSec)||0)-(Number(track.trimStartSec)||0));
      const durationFrames=durationSec*project.fps;
      if((track.durationSec||0)>0){
        const startOffset=Number(track.offsetFrames)||0;
        const clip=document.createElement("button");
        clip.type="button";
        clip.className="timeline-audio-clip"+(track.id===activeTrackId?" active":"")+(track.muted?" muted":"")+(missingAudioTrackIds.has(track.id)?" missing":"");
        clip.dataset.audioTrackId=track.id;
        clip.dataset.offsetFrames=String(startOffset);
        clip.setAttribute("aria-label",(track.name||"Audio clip")+" · starts at frame "+Math.max(1,Math.round(startOffset)+1)+" · drag to move");
        clip.title="Drag to position this audio clip on the animation timeline";
        clip.style.left=timelinePxForFrame(startOffset)+"px";
        clip.style.width=Math.max(28,timelinePxForFrame(startOffset+durationFrames)-timelinePxForFrame(startOffset))+"px";
        const waveform=document.createElement("canvas");
        waveform.className="timeline-audio-clip-waveform";
        waveform.width=Math.max(160,Math.min(1200,Math.round(parseFloat(clip.style.width)||160)));
        waveform.height=26;
        const waveCtx=waveform.getContext("2d");
        if(waveCtx){
          const peaks=track.peaks||[];
          const barGap=2;
          const count=Math.min(waveform.width,Math.max(1,peaks.length));
          waveCtx.clearRect(0,0,waveform.width,waveform.height);
          for(let x=0;x<count;x++){
            const peak=Math.max(0,Math.min(1,Number(peaks[Math.floor(x/Math.max(1,count)*peaks.length)]||0)));
            const barHeight=Math.max(2,peak*(waveform.height-5));
            waveCtx.fillStyle=track.muted?"rgba(148,163,184,.62)":"rgba(82,226,190,.9)";
            const px=x*(waveform.width/count);
            waveCtx.fillRect(px,(waveform.height-barHeight)/2,Math.max(1,waveform.width/count-barGap),barHeight);
          }
        }
        const clipName=document.createElement("span");
        clipName.className="timeline-audio-clip-name";
        clipName.textContent=track.name||"Audio";
        clip.append(waveform,clipName);
        let clipDrag=null,dragged=false;
        const updateClipPosition=()=>{
          const left=timelinePxForFrame(Number(track.offsetFrames)||0);
          const right=timelinePxForFrame((Number(track.offsetFrames)||0)+durationFrames);
          clip.style.left=left+"px";
          clip.style.width=Math.max(28,right-left)+"px";
          clip.dataset.offsetFrames=String(track.offsetFrames||0);
          clip.setAttribute("aria-label",(track.name||"Audio clip")+" · starts at frame "+Math.max(1,Math.round(track.offsetFrames||0)+1)+" · drag to move");
        };
        clip.addEventListener("pointerdown",event=>{
          if(event.button!==0)return;
          event.preventDefault();
          event.stopPropagation();
          activeTrackId=track.id;
          syncLoadedAudioBuffer();
          strip.querySelectorAll(".timeline-audio-row").forEach(element=>element.classList.toggle("active-audio-track",element===row));
          strip.querySelectorAll(".timeline-audio-label").forEach(element=>element.classList.toggle("active",element===label));
          clip.classList.add("active","dragging");
          clip.setPointerCapture(event.pointerId);
          clipDrag={pointerId:event.pointerId,startX:event.clientX,startOffset:Number(track.offsetFrames)||0,snapshotTaken:false};
          dragged=false;
          drawAudioWaveform();
        });
        clip.addEventListener("pointermove",event=>{
          if(!clipDrag||event.pointerId!==clipDrag.pointerId)return;
          const deltaPx=event.clientX-clipDrag.startX;
          if(!clipDrag.snapshotTaken&&Math.abs(deltaPx)<3)return;
          if(!clipDrag.snapshotTaken){snapshot();clipDrag.snapshotTaken=true;dragged=true;}
          const deltaFrames=Math.round(timelineFrameForPx(deltaPx));
          track.offsetFrames=Math.max(-240,Math.min(480,clipDrag.startOffset+deltaFrames));
          updateClipPosition();
          clip.classList.add("dragging");
        });
        const finishClipDrag=event=>{
          if(!clipDrag||event.pointerId!==clipDrag.pointerId)return;
          const committed=clipDrag.snapshotTaken;
          clipDrag=null;
          clip.classList.remove("dragging");
          if(committed){
            syncLegacyAudio();
            markDirty(false,false);
            drawAudioWaveform();
            updateUndoButtons();
            toast("Placed "+(track.name||"audio clip")+" at frame "+Math.max(1,Math.round(track.offsetFrames||0)+1));
          }
        };
        clip.addEventListener("pointerup",finishClipDrag);
        clip.addEventListener("pointercancel",finishClipDrag);
        clip.addEventListener("click",event=>{
          if(dragged){event.preventDefault();event.stopPropagation();dragged=false;}
        });
        clip.addEventListener("keydown",event=>{
          if(event.key==="Enter"||event.key===" "){
            event.preventDefault();
            activeTrackId=track.id;
            syncLoadedAudioBuffer();
            drawAudioWaveform();
            renderFramesStrip();
          }
        });
        content.append(clip);
      }else{
        const empty=document.createElement("button");
        empty.type="button";
        empty.className="timeline-audio-empty";
        empty.textContent="＋ Import audio onto this track";
        empty.onclick=()=>{
          activeTrackId=track.id;
          syncLoadedAudioBuffer();
          drawAudioWaveform();
          $("audioFileInput")?.click();
        };
        content.append(empty);
      }
      content.addEventListener("click",event=>{
        if(event.target!==content||!track.durationSec)return;
        const rect=content.getBoundingClientRect();
        const offset=Math.max(-240,Math.min(480,Math.round(timelineFrameForPx(event.clientX-rect.left))));
        snapshot();
        track.offsetFrames=offset;
        activeTrackId=track.id;
        syncLegacyAudio();
        markDirty(false,false);
        drawAudioWaveform();
        renderFramesStrip();
        toast("Moved audio to frame "+Math.max(1,offset+1));
      });
      row.append(label,content);
      strip.append(row);
    });

    strip.scrollLeft=previousScrollLeft;
    strip.scrollTop=previousScrollTop;
    const totalFrames=project.frames.reduce((total,frame)=>total+(frame.duration||1),0);
    const frameWord=project.frames.length===1?"frame":"frames";
    const selectedCount=selectedFrameIndices.size;
    $("timelineSummary").textContent=project.frames.length+" "+frameWord+" · "+(totalFrames/project.fps).toFixed(2)+"s"+(selectedCount>1?" · "+selectedCount+" selected":"");
    $("frameSelectionHint").textContent=selectedCount>1?selectedCount+" frames selected · holds & buttons apply to selection":"Click · Shift range · Ctrl/⌘ toggle";
    const multi=selectedCount>1,activeLayer=layerNow();
    if($("duplicateFrameBtn")){$("duplicateFrameBtn").textContent=multi?"Duplicate ("+selectedCount+")":"Duplicate";$("duplicateFrameBtn").disabled=selectedCount===0||project.frames.length+selectedCount>MAX_FRAMES;}
    if($("clearFrameBtn")){$("clearFrameBtn").textContent=multi?"Clear ("+selectedCount+")":"Clear layer";$("clearFrameBtn").disabled=!selectedFramesForBatch().some(index=>project.frames[index]?.layers.some(layer=>layer.id===activeLayer?.id&&!layer.locked&&(layer.strokes.length||layer.rasterCelId)));}
    if($("deleteFrameBtn")){$("deleteFrameBtn").textContent=multi?"Delete ("+selectedCount+")":"Delete";$("deleteFrameBtn").disabled=selectedCount===0;}
    updateLoopButtons();
  }

  function normalizeFrameSelection(){
    const length=project?.frames?.length||0;
    if(!length){currentFrame=0;lastSelectedFrame=0;selectedFrameIndices=new Set();return[];}
    currentFrame=Math.max(0,Math.min(length-1,Number.isInteger(currentFrame)?currentFrame:0));
    if(loopStart!==null||loopEnd!==null){
      const r=clampLoopRange(loopStart,loopEnd,length);
      if(loopStart!==null)loopStart=r.start;
      if(loopEnd!==null)loopEnd=r.end;
    }
    const indices=[...selectedFrameIndices].filter(index=>Number.isInteger(index)&&index>=0&&index<length);
    if(!indices.includes(currentFrame))indices.push(currentFrame);
    selectedFrameIndices=new Set(indices.sort((a,b)=>a-b));
    if(!selectedFrameIndices.has(lastSelectedFrame))lastSelectedFrame=currentFrame;
    return [...selectedFrameIndices];
  }
  function selectedFramesForBatch(){return normalizeFrameSelection();}
  function refreshFrameSelectionPresentation(previousFrame=currentFrame,refreshAll=false){
    const cards=$("framesStrip").querySelectorAll(".frame-card");
    const indices=refreshAll?Array.from({length:cards.length},(_,index)=>index):[...new Set([previousFrame,currentFrame])];
    for(const index of indices){
      const card=cards[index];
      if(!card)continue;
      const selected=selectedFrameIndices.has(index),current=index===currentFrame;
      card.classList.toggle("selected",current);
      card.classList.toggle("multi-selected",selected);
      const button=card.querySelector(".frame-select");
      if(button){
        button.setAttribute("aria-pressed",String(selected));
        button.setAttribute("aria-current",String(current));
        button.setAttribute("aria-label","Select frame "+(index+1)+(current?", current":"")+(selected?", selected":""));
        button.tabIndex=current?0:-1;
      }
      card.draggable=!playing;
    }
    const rows=$("framesStrip").querySelectorAll(".timeline-track-row");
    for(const row of rows){
      const active=row.dataset.layerId===selectedLayerId;
      row.classList.toggle("active-layer",active);
      row.querySelector(".timeline-track-label")?.classList.toggle("active",active);
      const cells=row.querySelectorAll(".timeline-cel");
      for(const index of [previousFrame,currentFrame]){
        const cell=cells[index];
        if(!cell)continue;
        const selected=selectedFrameIndices.has(index),current=index===currentFrame;
        cell.classList.toggle("current",current);
        cell.classList.toggle("active",current);
        cell.classList.toggle("multi-selected",selected);
        cell.setAttribute("aria-current",String(current));
        cell.setAttribute("aria-pressed",String(selected));
        cell.setAttribute("aria-label",(cell.dataset.labelBase||"Cel")+(current?", current frame":"")+(selected?", selected":""));
        cell.title=cell.getAttribute("aria-label");
        cell.tabIndex=current&&active?0:-1;
      }
    }
    const total=project.frames.reduce((sum,frame)=>sum+(frame.duration||1),0),selectedCount=selectedFrameIndices.size;
    $("timelineSummary").textContent=project.frames.length+" frame"+(project.frames.length===1?"":"s")+" · "+(total/project.fps).toFixed(2)+"s"+(selectedCount>1?" · "+selectedCount+" selected":"");
    $("frameSelectionHint").textContent=selectedCount>1?selectedCount+" frames selected · holds & buttons apply to selection":"Click · Shift range · Ctrl/⌘ toggle";
    if($("duplicateFrameBtn")){$("duplicateFrameBtn").textContent=selectedCount>1?"Duplicate ("+selectedCount+")":"Duplicate";$("duplicateFrameBtn").disabled=selectedCount===0||project.frames.length+selectedCount>MAX_FRAMES;}
    if($("deleteFrameBtn")){$("deleteFrameBtn").textContent=selectedCount>1?"Delete ("+selectedCount+")":"Delete";$("deleteFrameBtn").disabled=selectedCount===0;}
    const activeLayer=layerNow();
    if($("clearFrameBtn")){$("clearFrameBtn").textContent=selectedCount>1?"Clear ("+selectedCount+")":"Clear layer";$("clearFrameBtn").disabled=!selectedFramesForBatch().some(index=>project.frames[index]?.layers.some(layer=>layer.id===activeLayer?.id&&!layer.locked&&layer.strokes.length));}
    if(playing)scrollTimelineFrameIntoView(currentFrame);
  }

  function scrollTimelineFrameIntoView(index){
    const card=$("framesStrip").querySelectorAll(".frame-card")[index];
    card?.scrollIntoView({block:"nearest",inline:"nearest"});
  }
  function focusTimelineFrameCard(index){
    const button=$("framesStrip").querySelectorAll(".frame-select")[index];
    button?.focus({preventScroll:true});
  }
  function focusTimelineCell(layerId,index){
    const rows=$("framesStrip").querySelectorAll(".timeline-track-row");
    for(const row of rows){
      if(row.dataset.layerId!==layerId)continue;
      const cell=[...row.querySelectorAll(".timeline-cel")].find(item=>Number(item.dataset.frameIndex)===index);
      if(cell){cell.scrollIntoView({block:"nearest",inline:"nearest"});cell.focus({preventScroll:true});}
      return;
    }
  }
  function focusTimelineTrackControl(layerId,selector,index=0){
    const rows=$("framesStrip").querySelectorAll(".timeline-track-row");
    for(const row of rows){
      if(row.dataset.layerId!==layerId)continue;
      row.querySelectorAll(selector)[index]?.focus({preventScroll:true});
      return;
    }
  }
  function handleTimelineGridKeydown(event){
    const cell=event.target?.closest?.(".timeline-cel");
    if(cell){
      const row=cell.closest(".timeline-track-row");
      const rows=[...$("framesStrip").querySelectorAll(".timeline-track-row")];
      const rowIndex=rows.indexOf(row);
      let nextFrame=Number(cell.dataset.frameIndex);
      if(event.key==="ArrowLeft")nextFrame=Math.max(0,nextFrame-1);
      else if(event.key==="ArrowRight")nextFrame=Math.min(project.frames.length-1,nextFrame+1);
      else if(event.key==="Home")nextFrame=0;
      else if(event.key==="End")nextFrame=project.frames.length-1;
      else if(event.key==="ArrowUp"||event.key==="ArrowDown"){
        const nextRow=rows[rowIndex+(event.key==="ArrowUp"?-1:1)];
        if(!nextRow)return;
        event.preventDefault();event.stopPropagation();
        selectedLayerId=nextRow.dataset.layerId;
        setSelection([]);
        renderAll();
        focusTimelineCell(selectedLayerId,currentFrame);
        return;
      }else return;
      event.preventDefault();event.stopPropagation();
      selectedLayerId=row.dataset.layerId;
      selectFrameCard(nextFrame,event);
      focusTimelineCell(selectedLayerId,currentFrame);
      return;
    }
    const selectButton=event.target?.closest?.(".frame-select");
    if(!selectButton||event.target!==selectButton)return;
    const card=selectButton.closest(".frame-card");
    if(!card)return;
    let nextFrame=Number(card.dataset.frameIndex);
    if(event.key==="ArrowLeft")nextFrame=Math.max(0,nextFrame-1);
    else if(event.key==="ArrowRight")nextFrame=Math.min(project.frames.length-1,nextFrame+1);
    else if(event.key==="Home")nextFrame=0;
    else if(event.key==="End")nextFrame=project.frames.length-1;
    else return;
    event.preventDefault();event.stopPropagation();
    selectFrameCard(nextFrame,event);
    scrollTimelineFrameIntoView(currentFrame);
    focusTimelineFrameCard(currentFrame);
  }
  function selectFrame(index){
    if(playing)stopPlayback();
    const requested=Number.isInteger(index)?index:currentFrame;
    currentFrame=Math.max(0,Math.min(project.frames.length-1,requested));
    selectedFrameIndices=new Set([currentFrame]);
    lastSelectedFrame=currentFrame;
    setSelection([]);
    renderAll();
    scrollTimelineFrameIntoView(currentFrame);
  }
  function selectFrameCard(index,event){
    if(playing)stopPlayback();
    if(!Number.isInteger(index)||index<0||index>=project.frames.length)return;
    if(event.shiftKey){
      const anchor=selectedFrameIndices.has(lastSelectedFrame)?lastSelectedFrame:currentFrame;
      const start=Math.min(anchor,index),end=Math.max(anchor,index);
      if(!event.ctrlKey&&!event.metaKey)selectedFrameIndices.clear();
      for(let frameIndex=start;frameIndex<=end;frameIndex++)selectedFrameIndices.add(frameIndex);
      currentFrame=index;
    }else if(event.ctrlKey||event.metaKey){
      if(selectedFrameIndices.has(index)){
        if(selectedFrameIndices.size>1){
          selectedFrameIndices.delete(index);
          if(currentFrame===index)currentFrame=[...selectedFrameIndices].sort((a,b)=>Math.abs(a-index)-Math.abs(b-index)||a-b)[0];
        }
      }else{
        selectedFrameIndices.add(index);
        currentFrame=index;
      }
      lastSelectedFrame=currentFrame;
    }else{
      selectedFrameIndices=new Set([index]);
      currentFrame=index;
      lastSelectedFrame=index;
    }
    normalizeFrameSelection();
    setSelection([]);
    renderAll();
    scrollTimelineFrameIntoView(currentFrame);
  }

  function moveFrameGroup(indices,to){
    if(playing)stopPlayback();
    const ordered=[...new Set(indices)].filter(i=>i>=0&&i<project.frames.length).sort((a,b)=>a-b);
    if(!ordered.length||!Number.isInteger(to)||to<0||to>=project.frames.length||ordered.includes(to))return false;
    snapshot();
    const moving=ordered.map(index=>project.frames[index]);
    const originalCurrent=currentFrame;
    const currentMovingIndex=ordered.indexOf(originalCurrent);
    const insertAt=to-ordered.filter(index=>index<to).length;
    for(const index of ordered.slice().reverse())project.frames.splice(index,1);
    project.frames.splice(insertAt,0,...moving);
    if(currentMovingIndex>=0)currentFrame=insertAt+currentMovingIndex;
    else{
      const remainingCurrent=originalCurrent-ordered.filter(index=>index<originalCurrent).length;
      currentFrame=remainingCurrent+(insertAt<=remainingCurrent?moving.length:0);
    }
    selectedFrameIndices=new Set(moving.map((_,offset)=>insertAt+offset));lastSelectedFrame=currentFrame;
    setSelection([]);markDirty(false,false);renderAll();toast(`${moving.length} frames reordered`);return true;
  }
  function clearLayerOnSelectedFrames(){
    if(playing)stopPlayback();
    const indices=selectedFramesForBatch();
    const targets=indices.map(i=>project.frames[i].layers.find(layer=>layer.id===selectedLayerId)).filter(layer=>layer&&!layer.locked&&(layer.strokes.length||layer.rasterCelId));
    if(!targets.length){toast("No unlocked artwork on the selected frames");return false;}
    snapshot();for(const layer of targets){layer.strokes=[];layer.rasterCelId=null;invalidateLayerBitmap(layer);}
    setSelection([]);markDirty(true);renderAll();toast(`Cleared active layer on ${targets.length} frame${targets.length===1?"":"s"}`,{undo:true});return true;
  }
  function duplicateSelectedFrames(){
    if(playing)stopPlayback();
    const indices=selectedFramesForBatch().sort((a,b)=>a-b);
    if(!indices.length)return false;
    if(project.frames.length+indices.length>MAX_FRAMES){toast("This project is limited to "+MAX_FRAMES+" frames in this version");return false;}
    snapshot();
    const insertAt=indices[indices.length-1]+1;
    const copies=indices.map(index=>clone(project.frames[index]));
    project.frames.splice(insertAt,0,...copies);
    selectedFrameIndices=new Set(copies.map((_,offset)=>insertAt+offset));
    currentFrame=insertAt+Math.max(0,indices.indexOf(currentFrame));
    lastSelectedFrame=currentFrame;setSelection([]);markDirty();renderAll();toast(`${copies.length} frame${copies.length===1?"":"s"} duplicated`);return true;
  }
  function deleteSelectedFrames(){
    if(playing)stopPlayback();
    const indices=selectedFramesForBatch().sort((a,b)=>a-b);
    if(!indices.length)return false;
    snapshot();
    if(indices.length===project.frames.length){
      const first=project.frames[0];for(const frame of project.frames){invalidateFrameThumbnail(frame);for(const layer of frame.layers)invalidateLayerBitmap(layer);}
      project.frames=[emptyFrame(first.layers)];currentFrame=0;selectedFrameIndices=new Set([0]);lastSelectedFrame=0;
    }else{
      const activePosition=indices.indexOf(currentFrame);
      for(const index of indices){const frame=project.frames[index];invalidateFrameThumbnail(frame);for(const layer of frame.layers)invalidateLayerBitmap(layer);}
      for(const index of indices.slice().reverse())project.frames.splice(index,1);
      if(activePosition>=0){currentFrame=Math.min(indices[0],project.frames.length-1);}else currentFrame-=indices.filter(i=>i<currentFrame).length;
      currentFrame=Math.max(0,Math.min(project.frames.length-1,currentFrame));
      selectedFrameIndices=new Set([currentFrame]);lastSelectedFrame=currentFrame;
    }
    setSelection([]);markDirty();renderAll();toast(`${indices.length} frame${indices.length===1?"":"s"} deleted`,{undo:true});return true;
  }

  function renderLayers(){
    const list=$("layerList");list.innerHTML="";
    const layers=project.frames[currentFrame].layers;
    const groupSeen=new Set();
    layers.slice().reverse().forEach(layer=>{
      const group=groupForLayer(layer);
      if(group&&!groupSeen.has(group.id)){
        groupSeen.add(group.id);
        const header=document.createElement("div");header.className="layer-group"+(group.parentId?" nested":"");
        const collapse=document.createElement("button");collapse.textContent=group.collapsed?"▸":"▾";collapse.title=group.collapsed?"Expand group":"Collapse group";
        collapse.onclick=()=>{snapshot();group.collapsed=!group.collapsed;markDirty();renderLayers();};
        const eye=document.createElement("button");eye.innerHTML=group.visible===false?ICO_EYE_OFF:ICO_EYE_ON;eye.title="Toggle group visibility";
        eye.onclick=()=>{snapshot();group.visible=group.visible===false?true:false;markDirty(true);renderAll();};
        const label=document.createElement("span");label.className="group-name";label.textContent=group.name;
        label.ondblclick=async()=>{const value=await promptDialog("Rename group",group.name,"Rename");if(value&&value.trim()){snapshot();group.name=value.trim();markDirty();renderLayers();}};
        const nestSelect=document.createElement("select");nestSelect.title="Parent group";nestSelect.style.maxWidth="72px";nestSelect.style.fontSize="9px";
        const rootOpt=document.createElement("option");rootOpt.value="";rootOpt.textContent="Root";nestSelect.append(rootOpt);
        for(const cand of project.groups){if(cand.id!==group.id){const o=document.createElement("option");o.value=cand.id;o.textContent=cand.name;nestSelect.append(o);}}
        nestSelect.value=group.parentId||"";
        nestSelect.onchange=()=>{snapshot();group.parentId=nestSelect.value||null;markDirty(true);renderLayers();renderStage();};
        const motionKey=document.createElement("button");
        motionKey.className="layer-mini"+(project.frames[currentFrame]?.groupTransforms?.[group.id]?" toggle-active":"");
        motionKey.textContent="◇";motionKey.title="Set or remove character group transform key on this frame";
        motionKey.setAttribute("aria-label","Character group transform key");
        motionKey.onclick=async()=>{
          const existing=project.frames[currentFrame]?.groupTransforms?.[group.id];
          if(existing){
            snapshot();delete project.frames[currentFrame].groupTransforms[group.id];
            markDirty(true);renderAll();toast(`Transform key removed from "${group.name}"`);
            return;
          }
          const current=interpolateGroupTransformAt(project.frames,group.id,currentFrame,group.transform);
          const value=await promptDialog("Character group transform",`${current.x.toFixed(1)}, ${current.y.toFixed(1)}, ${current.scaleX.toFixed(2)}, ${current.rotationDeg.toFixed(1)}`,"Set Key");
          if(!value)return;
          const parts=value.split(/[,;\s]+/).filter(Boolean).map(Number);
          if(parts.length!==4||!parts.every(Number.isFinite)||parts[2]<=0){
            toast("Enter x, y, positive scale and rotation, separated by commas");
            return;
          }
          snapshot();
          project.frames[currentFrame].groupTransforms=project.frames[currentFrame].groupTransforms||{};
          project.frames[currentFrame].groupTransforms[group.id]={
            x:parts[0],y:parts[1],scaleX:parts[2],scaleY:parts[2],rotationDeg:parts[3],easing:"ease-in-out"
          };
          markDirty(true);renderAll();toast(`Transform key set for "${group.name}"`);
        };
        motionKey.title=project.frames[currentFrame]?.groupTransforms?.[group.id]
          ?`Remove transform key from "${group.name}"`
          :`Set transform key for "${group.name}" (x,y,scale,rotation)`;
        motionKey.ondblclick=event=>event.stopPropagation();
        header.append(collapse,eye,label,nestSelect,motionKey);list.append(header);
      }
      if(group&&(group.collapsed||(group.parentId&&project.groups.find(g=>g.id===group.parentId)?.collapsed)))return;
      const row=document.createElement("div");row.className="layer-row"+(layer.id===selectedLayerId?" selected":"")+(group?" nested":"");
      const eye=document.createElement("button");eye.className="eye";eye.innerHTML=layer.visible?ICO_EYE_ON:ICO_EYE_OFF;eye.title=layer.visible?"Hide layer":"Show layer";
      eye.onclick=e=>{e.stopPropagation();snapshot();for(const f of project.frames){const l=f.layers.find(x=>x.id===layer.id);if(l)l.visible=!l.visible;}markDirty(true);renderAll();};
      const lock=document.createElement("button");lock.className="layer-mini";lock.innerHTML=layer.locked?ICO_LOCK:ICO_UNLOCK;lock.title=layer.locked?"Unlock layer":"Lock layer";
      lock.onclick=e=>{e.stopPropagation();snapshot();for(const f of project.frames){const l=f.layers.find(x=>x.id===layer.id);if(l)l.locked=!l.locked;}markDirty();renderAll();};
      const soloBtn=document.createElement("button");soloBtn.className="layer-mini"+(soloLayerId===layer.id?" toggle-active":"");soloBtn.textContent="S";soloBtn.title="Solo layer on stage";soloBtn.setAttribute("aria-pressed",String(soloLayerId===layer.id));
      soloBtn.onclick=e=>{e.stopPropagation();soloLayerId=soloLayerId===layer.id?null:layer.id;renderLayers();renderStage();toast(soloLayerId===layer.id?`Soloing "${layer.name}"`:"Layer solo off");};
      const alphaBtn=document.createElement("button");alphaBtn.className="layer-mini"+(layer.alphaLock?" toggle-active":"");alphaBtn.textContent="α";alphaBtn.title="Alpha Lock (new strokes stay inside existing pixels)";
      alphaBtn.onclick=e=>{e.stopPropagation();snapshot();for(const f of project.frames){const l=f.layers.find(x=>x.id===layer.id);if(l)l.alphaLock=!l.alphaLock;}markDirty();renderLayers();toast(layer.alphaLock?"Alpha Lock disabled":"Alpha Lock enabled");};
      const clipBtn=document.createElement("button");clipBtn.className="layer-mini"+(layer.clipToBelow?" toggle-active":"");clipBtn.textContent="↳";clipBtn.title="Clip layer to layer below";
      clipBtn.onclick=e=>{e.stopPropagation();snapshot();for(const f of project.frames){const l=f.layers.find(x=>x.id===layer.id);if(l)l.clipToBelow=!l.clipToBelow;}markDirty(true);renderAll();toast(layer.clipToBelow?"Clipping mask off":"Clipped to layer below");};
      const name=document.createElement("button");name.className="layer-name";name.textContent=layer.name;name.title="Click to select · double-click to rename";
      name.onclick=()=>{selectedLayerId=layer.id;setSelection([]);renderLayers();renderStage();};
      name.ondblclick=async()=>{const value=await promptDialog("Rename layer",layer.name,"Rename");if(value&&value.trim()){snapshot();for(const f of project.frames){const l=f.layers.find(x=>x.id===layer.id);if(l)l.name=value.trim();}markDirty();renderLayers();}};
      const actions=document.createElement("div");actions.className="layer-actions";
      const up=document.createElement("button");up.className="layer-mini";up.innerHTML=ICO_UP;up.title="Move up";up.disabled=layers.findIndex(x=>x.id===layer.id)===layers.length-1;up.onclick=e=>{e.stopPropagation();moveLayer(layer.id,1);};
      const down=document.createElement("button");down.className="layer-mini";down.innerHTML=ICO_DOWN;down.title="Move down";down.disabled=layers.findIndex(x=>x.id===layer.id)===0;down.onclick=e=>{e.stopPropagation();moveLayer(layer.id,-1);};
      const del=document.createElement("button");del.className="layer-mini danger";del.innerHTML=ICO_DEL;del.title="Delete layer";
      del.onclick=e=>{e.stopPropagation();if(layers.length===1){toast("At least one layer is required");return;}snapshot();if(soloLayerId===layer.id)soloLayerId=null;for(const f of project.frames){const removed=f.layers.find(x=>x.id===layer.id);invalidateLayerBitmap(removed);f.layers=f.layers.filter(x=>x.id!==layer.id);}selectedLayerId=project.frames[currentFrame].layers[0].id;setSelection([]);markDirty(true);renderAll();};
      actions.append(up,down,del);row.append(eye,lock,soloBtn,alphaBtn,clipBtn,name,actions);
      const settings=document.createElement("div");settings.className="layer-settings";
      const blend=document.createElement("select");blend.title="Blend mode";
      [["source-over","Normal"],["multiply","Multiply"],["screen","Screen"],["overlay","Overlay"],["darken","Darken"],["lighten","Lighten"]].forEach(([value,label])=>{const o=document.createElement("option");o.value=value;o.textContent=label;blend.append(o);});
      blend.value=layer.blendMode||"source-over";blend.onchange=()=>{snapshot();for(const f of project.frames){const l=f.layers.find(x=>x.id===layer.id);if(l)l.blendMode=blend.value;}markDirty(true);renderAll();};
      const groupSelect=document.createElement("select");groupSelect.title="Group";
      const ungroup=document.createElement("option");ungroup.value="";ungroup.textContent="Ungrouped";groupSelect.append(ungroup);
      for(const g of project.groups){const o=document.createElement("option");o.value=g.id;o.textContent=g.name;groupSelect.append(o);}
      groupSelect.value=layer.groupId||"";groupSelect.onchange=()=>{snapshot();for(const f of project.frames){const l=f.layers.find(x=>x.id===layer.id);if(l)l.groupId=groupSelect.value||null;}markDirty(true);renderLayers();renderStage();};
      settings.append(blend,groupSelect);row.append(settings);
      row.onclick=()=>{selectedLayerId=layer.id;setSelection([]);renderLayers();renderStage();};list.append(row);
    });
    const selected=layerNow();
    $("layerOpacity").value=Math.round((selected?.opacity??1)*100);$("opacityOutput").textContent=$("layerOpacity").value+"%";
    const blurPx=selected?.fx?.blurPx||0,bright=selected?.fx?.brightness??100;
    if($("layerBlur")){$("layerBlur").value=String(blurPx);$("layerBlurOutput").textContent=blurPx+" px";}
    if($("layerBrightness")){$("layerBrightness").value=String(bright);$("layerBrightnessOutput").textContent=bright+"%";}
    $("mergeLayerBtn").disabled=!selected||layers.findIndex(x=>x.id===selected.id)<=0;
  }

  function renderXSheet(){
    const box=$("xsheetPanel");if(!box||!xsheetOpen)return;
    box.innerHTML="";
    const table=document.createElement("table");table.className="xsheet-table";
    const thead=document.createElement("thead"),hrow=document.createElement("tr");
    const corner=document.createElement("th");corner.className="row-head";corner.textContent="Track / Frame";hrow.append(corner);
    project.frames.forEach((f,i)=>{
      const th=document.createElement("th");th.textContent=String(i+1).padStart(2,"0");
      if(i===currentFrame)th.style.color="var(--accent2)";
      th.style.cursor="pointer";th.onclick=()=>selectFrame(i);
      hrow.append(th);
    });
    thead.append(hrow);table.append(thead);
    const tbody=document.createElement("tbody");
    const layerDefs=project.frames[0]?.layers||[];
    for(const ldef of layerDefs){
      const tr=document.createElement("tr");
      const rh=document.createElement("td");rh.className="row-head";rh.textContent=ldef.name;tr.append(rh);
      project.frames.forEach((f,i)=>{
        const td=document.createElement("td");
        const cel=f.layers.find(l=>l.id===ldef.id);
        const cnt=(cel?.strokes?.length||0)+(cel?.rasterCelId?1:0);
        td.className="xsheet-cell"+(cnt?" has-art":"")+(i===currentFrame?" active-col":"");
        td.textContent=cnt?String(cnt):"·";
        td.title="Click to edit cell · Double-click empty cell to hold the previous frame artwork";
        td.onclick=()=>{selectedLayerId=ldef.id;selectFrame(i);};
        td.ondblclick=()=>{
          if(cnt===0&&i>0&&cel&&!cel.locked){
            const prevCel=project.frames[i-1]?.layers?.find(l=>l.id===ldef.id);
            if(prevCel&&(prevCel.strokes?.length||prevCel.rasterCelId)){
              snapshot();cel.strokes=clone(prevCel.strokes||[]);cel.rasterCelId=prevCel.rasterCelId||null;
              invalidateLayerBitmap(cel);selectedLayerId=ldef.id;markDirty();selectFrame(i);
              toast(`Held previous artwork on frame ${i+1}`);
            }
          }
        };
        tr.append(td);
      });
      tbody.append(tr);
    }
    const camTr=document.createElement("tr");
    camTr.append(Object.assign(document.createElement("td"),{className:"row-head",textContent:"2.5D Camera"}));
    project.frames.forEach((f,i)=>{
      const td=document.createElement("td");const hasKey=Boolean(f.camera?.keyframe);
      td.className="xsheet-cell"+(hasKey?" has-cam":"")+(i===currentFrame?" active-col":"");
      td.textContent=hasKey?"◆":"·";
      td.title=hasKey?"Click to clear camera keyframe":"Click to set camera keyframe on frame "+(i+1);
      td.onclick=()=>{
        snapshot();
        if(f.camera?.keyframe){delete f.camera;toast(`Camera keyframe cleared on frame ${i+1}`);}
        else{const cam=interpolateCameraAt(project.frames,i);f.camera={...cam,keyframe:true,easing:$("camEasing")?.value||"ease-in-out"};toast(`Camera keyframe set on frame ${i+1}`);}
        markDirty(false,false);selectFrame(i);
      };
      camTr.append(td);
    });
    tbody.append(camTr);
    const rigTr=document.createElement("tr");
    rigTr.append(Object.assign(document.createElement("td"),{className:"row-head",textContent:"IK Rig / Mouth"}));
    project.frames.forEach((f,i)=>{
      const td=document.createElement("td");const hasRig=Boolean(f.rig?.enabled);
      td.className="xsheet-cell"+(hasRig?" has-rig":"")+(i===currentFrame?" active-col":"");
      td.textContent=(hasRig?"🦴":"")+(f.viseme&&f.viseme!=="rest"?f.viseme:"");
      if(!td.textContent)td.textContent="·";
      td.title="Click to toggle IK rig on frame "+(i+1);
      td.onclick=()=>{
        snapshot();
        if(f.rig?.enabled)f.rig.enabled=false;
        else f.rig=f.rig?{...f.rig,enabled:true}:createDefaultRigPose(W/2,Math.round(H*0.58));
        markDirty();selectFrame(i);
      };
      rigTr.append(td);
    });
    tbody.append(rigTr);
    table.append(tbody);box.append(table);
  }
  function renderSceneInspectorControls(){
    const resSel=$("resolutionSelect");
    if(resSel&&!resSel.options.length){
      for(const p of RESOLUTION_PRESETS){const o=document.createElement("option");o.value=`${p.width}x${p.height}`;o.textContent=p.label;resSel.append(o);}
    }
    if(resSel)resSel.value=`${W}x${H}`;
    const cam=interpolateCameraAt(project.frames,currentFrame);
    if($("camX")){$("camX").value=String(Math.round(cam.x));$("camXOut").textContent=String(Math.round(cam.x));}
    if($("camY")){$("camY").value=String(Math.round(cam.y));$("camYOut").textContent=String(Math.round(cam.y));}
    if($("camZoom")){$("camZoom").value=String(Math.round((cam.zoom||1)*100));$("camZoomOut").textContent=(cam.zoom||1).toFixed(2)+"×";}
    if($("camRot")){$("camRot").value=String(Math.round(cam.rotationDeg||0));$("camRotOut").textContent=Math.round(cam.rotationDeg||0)+"°";}
    if($("camEasing"))$("camEasing").value=project.frames[currentFrame]?.camera?.easing||"ease-in-out";
    const rig=project.frames[currentFrame]?.rig;
    if($("toggleRigBtn"))$("toggleRigBtn").textContent=rig?.enabled?"Rig: ON":"Enable Rig";
    if($("rigSpringToggle"))$("rigSpringToggle").checked=rig?.springEnabled??true;
    if($("frameVisemeSelect"))$("frameVisemeSelect").value=project.frames[currentFrame]?.viseme||"rest";
    drawAudioWaveform();
  }
  function activeTrack(){
    if(!project?.audioTracks||!project.audioTracks.length){
      if(project?.audio){
        const tr={id:"track-1",name:project.audio.name||"Track 1",durationSec:project.audio.durationSec||0,sampleRate:project.audio.sampleRate||44100,peaks:project.audio.peaks||[],visemes:project.audio.visemes||[],volume:1,muted:Boolean(audioMuted),offsetFrames:project.audio.offsetFrames||0,trimStartSec:project.audio.trimStartSec||0,trimEndSec:project.audio.trimEndSec||project.audio.durationSec||0,assetId:project.audio.assetId};
        project.audioTracks=[tr];
        activeTrackId=tr.id;
        return tr;
      }
      return null;
    }
    return project.audioTracks.find(t=>t.id===activeTrackId)||project.audioTracks[0]||null;
  }
  function syncLoadedAudioBuffer(){
    const track=activeTrack();
    loadedAudioBuffer=track?.assetId?audioBuffers.get(track.assetId)||null:null;
  }
  function decodedAudioMemoryBytes(buffer){
    const bytes=Number(buffer?.length)*Number(buffer?.numberOfChannels)*Float32Array.BYTES_PER_ELEMENT;
    return Number.isFinite(bytes)&&bytes>=0?bytes:Number.POSITIVE_INFINITY;
  }
  function cachedAudioMemoryBytes(excludingTrackId=null){
    const tracks=project?.audioTracks||[];
    const excludedAssetIds=new Set();
    if(excludingTrackId){
      const target=tracks.find(track=>track.id===excludingTrackId);
      if(target?.assetId&&!tracks.some(track=>track.id!==excludingTrackId&&track.assetId===target.assetId)){
        excludedAssetIds.add(target.assetId);
      }
    }
    let total=0;
    for(const [assetId,buffer] of audioBuffers){
      if(!excludedAssetIds.has(assetId))total+=decodedAudioMemoryBytes(buffer);
    }
    return total;
  }
  function assertProjectAudioMemoryBudget(decoded,targetTrackId=null){
    const requestedBytes=decodedAudioMemoryBytes(decoded);
    if(!Number.isFinite(requestedBytes)||requestedBytes<=0){
      throw new Error("The browser returned invalid decoded audio dimensions.");
    }
    const projectedBytes=cachedAudioMemoryBytes(targetTrackId)+requestedBytes;
    if(projectedBytes>MAX_PROJECT_DECODED_AUDIO_BYTES){
      const limitMiB=Math.round(MAX_PROJECT_DECODED_AUDIO_BYTES/(1024*1024));
      throw new Error(`This project would exceed its ${limitMiB} MiB decoded-audio memory limit. Remove or replace another track, or use a shorter/lower-channel audio file.`);
    }
  }
  function pruneAudioBuffersToCurrentProject(){
    const wanted=new Set((project?.audioTracks||[]).map(track=>track.assetId).filter(Boolean));
    for(const assetId of audioBuffers.keys())if(!wanted.has(assetId))audioBuffers.delete(assetId);
  }
  function syncLegacyAudio(){
    const tr=activeTrack();
    if(tr){
      project.audio={
        name:tr.name,
        durationSec:tr.durationSec,
        sampleRate:tr.sampleRate,
        peaks:tr.peaks,
        visemes:tr.visemes,
        assetId:tr.assetId,
        offsetFrames:tr.offsetFrames,
        trimStartSec:tr.trimStartSec,
        trimEndSec:tr.trimEndSec
      };
    }else{
      project.audio=null;
    }
  }
  function drawAudioWaveform(){
    const isLight=document.body.classList.contains("theme-light");
    const tracks=project?.audioTracks||[];
    const curTrack=activeTrack();
    const audio=curTrack||project?.audio;
    const peaks=curTrack?.peaks||audio?.peaks;
    const clip=audio?clampAudioClip(audio):null;

    const tabsBox=$("audioTrackTabs");
    if(tabsBox){
      tabsBox.innerHTML="";
      tracks.forEach((t,idx)=>{
        const tab=document.createElement("button");
        tab.type="button";
        tab.className="audio-track-tab"+(t.id===(curTrack?.id)?" active":"")+(t.muted?" muted-tab":"");
        const mediaMissing=(t.durationSec||0)>0&&(!t.assetId||missingAudioTrackIds.has(t.id));
        const memoryLimited=(t.durationSec||0)>0&&memoryLimitedAudioTrackIds.has(t.id);
        tab.textContent=`${idx+1}. ${t.name||`Track ${idx+1}`}${mediaMissing?" ⚠":memoryLimited?" ◌":""}`;
        tab.title=mediaMissing?`${t.name}: audio media is missing or could not be verified. Select this track and use Import to relink it.`:memoryLimited?`${t.name}: the audio file is saved, but it is not decoded because the project memory budget is full. Click to prioritize this track; another track may then be deferred.`:`Switch to ${t.name} (Vol: ${Math.round((t.volume??1)*100)}%${t.muted?" · Muted":""})`;
        tab.setAttribute("aria-label",tab.title);
        tab.onclick=()=>{
          activeTrackId=t.id;
          if(memoryLimitedAudioTrackIds.has(t.id))void restoreAudioAssetsForProject(project,t.id);
          else{syncLoadedAudioBuffer();drawAudioWaveform();renderFramesStrip();}
        };
        tabsBox.append(tab);
      });
      if(tracks.length<4){
        const addBtn=document.createElement("button");
        addBtn.type="button";
        addBtn.className="audio-track-tab add-tab";
        addBtn.textContent="＋ Track";
        addBtn.title="Add audio track (up to 4)";
        addBtn.onclick=()=>{
          if((project.audioTracks?.length||0)>=4){toast("Limit of 4 audio tracks reached");return;}
          if(!project.audioTracks)project.audioTracks=[];
          const newId=`track-${Date.now()}`;
          project.audioTracks.push({
            id:newId,
            name:`Track ${project.audioTracks.length+1}`,
            durationSec:0,
            sampleRate:44100,
            peaks:[],
            visemes:[],
            volume:1,
            muted:false,
            offsetFrames:0,
            trimStartSec:0,
            trimEndSec:0
          });
          activeTrackId=newId;
          markDirty(false,false);
          drawAudioWaveform();
          renderFramesStrip();
          $("audioFileInput")?.click();
        };
        tabsBox.append(addBtn);
      }
    }

    const activeMediaMissing=Boolean(curTrack&&curTrack.durationSec>0&&(!curTrack.assetId||missingAudioTrackIds.has(curTrack.id)));
    const activeMemoryLimited=Boolean(curTrack&&memoryLimitedAudioTrackIds.has(curTrack.id));
    if($("audioStatus"))$("audioStatus").textContent=audio&&audio.durationSec>0
      ?`${audio.name} · ${audio.durationSec.toFixed(1)}s${activeMediaMissing?" · Media missing — select this track and Import to relink":""}${activeMemoryLimited?" · Not loaded: project audio memory limit — click this track tab to prioritize it":""}`
      :"No audio loaded on this track.";
    if($("audioOffsetInput")&&document.activeElement!==$("audioOffsetInput"))$("audioOffsetInput").value=String(clip?clip.offsetFrames:0);
    if($("audioTrimStartInput")&&clip&&clip.durationSec>0&&document.activeElement!==$("audioTrimStartInput"))$("audioTrimStartInput").value=String(Math.round((clip.trimStartSec/clip.durationSec)*100));
    if($("audioTrimEndInput")&&clip&&clip.durationSec>0&&document.activeElement!==$("audioTrimEndInput"))$("audioTrimEndInput").value=String(Math.round((clip.trimEndSec/clip.durationSec)*100));
    if($("stripAudioVolInput")&&document.activeElement!==$("stripAudioVolInput")){
      const volPct=Math.round((curTrack?.volume??1)*100);
      $("stripAudioVolInput").value=String(volPct);
      if($("stripAudioVolOut"))$("stripAudioVolOut").textContent=volPct+"%";
    }
    const hasAudioTrack=Boolean(audio&&audio.durationSec>0);
    for(const id of ["audioOffsetInput","audioTrimStartInput","audioTrimEndInput","stripLipSyncBtn","stripMuteBtn","stripRemoveAudioBtn","stripAudioVolInput","stripPlaceAtPlayheadBtn"]){
      if($(id))$(id).disabled=!hasAudioTrack;
    }
    const trackMuted=Boolean(curTrack?.muted||audioMuted);
    if($("stripMuteBtn")){$("stripMuteBtn").textContent=trackMuted?"Unmute":"Mute";$("stripMuteBtn").classList.toggle("toggle-on",trackMuted);}
    const drawTarget=(canvas,isStrip)=>{
      if(!canvas)return;
      if(canvas.clientWidth>0&&canvas.clientHeight>0){
        const nextW=Math.max(120,Math.round(canvas.clientWidth));
        const nextH=Math.max(30,Math.round(canvas.clientHeight));
        if(canvas.width!==nextW||canvas.height!==nextH){canvas.width=nextW;canvas.height=nextH;}
      }
      const ctx=canvas.getContext("2d");if(!ctx)return;
      const cw=canvas.width,ch=canvas.height;
      ctx.clearRect(0,0,cw,ch);ctx.fillStyle=isLight?"#eef2f7":"#10161f";ctx.fillRect(0,0,cw,ch);
      if(!peaks||!peaks.length){
        ctx.strokeStyle=isLight?"rgba(15,23,42,.12)":"rgba(255,255,255,.1)";ctx.beginPath();ctx.moveTo(0,ch/2);ctx.lineTo(cw,ch/2);ctx.stroke();
        if(isStrip){
          ctx.fillStyle=isLight?"rgba(15,23,42,.55)":"rgba(255,255,255,.55)";
          ctx.font="500 11px sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";
          const label=cw<360?"Import or ● Mic":"Import audio or ● Mic to record · Shift+drag to offset";
          ctx.fillText(label,cw/2,ch/2);
        }
        return;
      }else{
        const sRatio=clip&&clip.durationSec>0?clip.trimStartSec/clip.durationSec:0;
        const eRatio=clip&&clip.durationSec>0?clip.trimEndSec/clip.durationSec:1;
        const barW=cw/peaks.length;
        for(let i=0;i<peaks.length;i++){
          const r=i/peaks.length;
          const inTrim=r>=sRatio&&r<=eRatio;
          ctx.fillStyle=inTrim?(trackMuted?"rgba(139,153,173,0.45)":(isLight?"#0e9f8b":"#52e2be")):(isLight?"rgba(15,23,42,0.16)":"rgba(255,255,255,0.14)");
          const h=Math.max(2,peaks[i]*(ch-6));
          ctx.fillRect(i*barW,(ch-h)/2,Math.max(1,barW-1),h);
        }
        ctx.fillStyle="rgba(0,0,0,0.28)";
        if(sRatio>0)ctx.fillRect(0,0,sRatio*cw,ch);
        if(eRatio<1)ctx.fillRect(eRatio*cw,0,(1-eRatio)*cw,ch);
        if(isStrip&&audio){
          ctx.fillStyle=isLight?"rgba(15,23,42,.72)":"rgba(238,243,250,.78)";
          ctx.font="600 10px sans-serif";ctx.textAlign="left";ctx.textBaseline="top";
          const off=clip?.offsetFrames||0;
          ctx.fillText(`${audio.name} · ${clip.playableSec.toFixed(1)}s${off?` · ${off>0?"+":""}${off}f`:""}`,6,3);
        }
      }
      const px=(project.frames.length>1?(currentFrame/(project.frames.length-1)):0.5)*cw;
      ctx.fillStyle=isLight?"#c47a0e":"#f4b768";
      ctx.fillRect(Math.max(0,Math.min(cw-2,px-1)),0,2,ch);
    };
    drawTarget($("waveformCanvas"),false);
    drawTarget($("timelineWaveformCanvas"),true);
  }
  if(typeof ResizeObserver!=="undefined"&&$("timelineWaveformCanvas")){
    new ResizeObserver(()=>{if(audioStripOpen)drawAudioWaveform();}).observe($("timelineWaveformCanvas"));
  }
  function syncFocusHud(){
    if($("focusFrameBadge"))$("focusFrameBadge").textContent=`${currentFrame+1} / ${project.frames.length}`;
    if($("focusPlayBtn"))$("focusPlayBtn").textContent=playing?"Ⅱ Pause":"▶ Play";
    if($("focusOnionBtn"))$("focusOnionBtn").classList.toggle("toggle-on",onion);
  }
  function renderMeta(){$("moveFrameLeftBtn").disabled=currentFrame<=0;$("moveFrameRightBtn").disabled=currentFrame>=project.frames.length-1;$("currentFrameLabel").textContent=`${currentFrame+1} / ${project.frames.length}`;const total=project.frames.reduce((n,f)=>n+(f.duration||1),0);const seconds=total/project.fps;$("durationLabel").textContent=`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,"0")}`;$("canvasInfo").textContent=`${W} × ${H} · ${project.fps} FPS`;if(document.activeElement!==$("frameExposure"))$("frameExposure").value=String(project.frames[currentFrame].duration||1);$("frameHoldLabel").textContent=selectedFrameIndices.size>1?"Hold ("+selectedFrameIndices.size+" selected)":"Hold";const scrubber=$("frameScrubber");if(scrubber){scrubber.max=String(Math.max(0,project.frames.length-1));scrubber.value=String(currentFrame);scrubber.disabled=project.frames.length<2;}syncFocusHud();}
  function updateHoldLayerExposureButton(){const button=$("holdLayerExposureBtn");if(!button)return;const layer=layerNow();const held=Boolean(layer?.holdOnBlankFrame);button.textContent=held?"Held on new frames":"Hold on new frames";button.setAttribute("aria-pressed",String(held));button.disabled=!layer||Boolean(layer.locked);}
  function renderAll(){renderStage();renderFramesStrip();renderXSheet();renderLayers();updateHoldLayerExposureButton();renderSceneInspectorControls();renderReferences();renderMeta();renderSwatches();renderBrushPreview();if(typeof renderContextBar==="function")renderContextBar();if(typeof renderInspectorContext==="function")renderInspectorContext();if(typeof updateQuickstartVisibility==="function")updateQuickstartVisibility();if(document.activeElement!==$("canvasBackground"))$("canvasBackground").value=project.canvas.background||"#ffffff";$("playBtn").textContent=playing?"Ⅱ Pause":"▶ Play";if($("mobPlayBtn"))$("mobPlayBtn").textContent=playing?"Ⅱ":"▶";syncFocusHud();updateUndoButtons();}

  function insertLocomotionCycle(kind: "walk" | "run"){
    if(playing)stopPlayback();
    const poseCount=8;
    if(project.frames.length+poseCount>MAX_FRAMES){
      toast("There is not enough timeline space for an eight-pose guide cycle");
      return false;
    }
    const layerCount=project.frames[0]?.layers?.length||1;
    if((project.frames.length+poseCount)*layerCount>MAX_FRAME_LAYER_CELLS){
      toast("The project has reached its frame/layer safety limit");
      return false;
    }
    snapshot();
    const source=project.frames[currentFrame];
    const poses=createLocomotionRigCycle(kind,W/2,H*.64,poseCount);
    const frames=poses.map(pose=>{
      const frame=clone(source);
      frame.duration=1;
      frame.rig=pose;
      return frame;
    });
    const insertAt=currentFrame+1;
    project.frames.splice(insertAt,0,...frames);
    currentFrame=insertAt;
    selectedFrameIndices=new Set(frames.map((_,index)=>insertAt+index));
    lastSelectedFrame=currentFrame;
    setSelection([]);
    markDirty(true);
    renderAll();
    toast("Inserted an eight-pose "+kind+" IK guide. It is a motion reference, not finished character artwork.");
    return true;
  }

  function addFrame(duplicate=false){if(playing)stopPlayback();normalizeFrameSelection();if(project.frames.length>=MAX_FRAMES){toast("This project is limited to "+MAX_FRAMES+" frames in this version");return false;}if(typeof dismissQuickstart==="function")dismissQuickstart();snapshot();const current=project.frames[currentFrame];let next;if(duplicate)next=clone(current);else next=emptyFrame(current.layers);project.frames.splice(currentFrame+1,0,next);currentFrame++;selectedFrameIndices=new Set([currentFrame]);lastSelectedFrame=currentFrame;setSelection([]);markDirty();renderAll();toast(duplicate?"Frame duplicated":"Blank frame added");return true;}
  function moveFrame(from,to){if(playing)stopPlayback();normalizeFrameSelection();if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=project.frames.length||to>=project.frames.length||from===to)return false;snapshot();const [frame]=project.frames.splice(from,1);project.frames.splice(to,0,frame);currentFrame=to;selectedFrameIndices=new Set([currentFrame]);lastSelectedFrame=currentFrame;setSelection([]);markDirty(false,false);renderAll();toast(`Frame moved to position ${to+1}`);return true;}
  function clearActiveLayer(){const layer=layerNow();if(!layer){return;}if(layer.locked){toast("This layer is locked");return;}if(!layer.strokes.length&&!layer.rasterCelId){toast("Active layer is already empty");return;}snapshot();layer.strokes=[];layer.rasterCelId=null;invalidateLayerBitmap(layer);setSelection([]);markDirty();renderAll();toast(`Cleared "${layer.name}" on frame ${currentFrame+1}`,{undo:true});}
  function deleteFrame(){if(playing)stopPlayback();normalizeFrameSelection();if(project.frames.length===1){snapshot();for(const layer of project.frames[0].layers)invalidateLayerBitmap(layer);project.frames[0]=emptyFrame(project.frames[0].layers);selectedFrameIndices=new Set([0]);lastSelectedFrame=0;markDirty();renderAll();toast("Frame cleared",{undo:true});return;}snapshot();const removedFrame=project.frames[currentFrame];invalidateFrameThumbnail(removedFrame);for(const layer of removedFrame.layers)invalidateLayerBitmap(layer);project.frames.splice(currentFrame,1);currentFrame=Math.min(currentFrame,project.frames.length-1);selectedFrameIndices=new Set([currentFrame]);lastSelectedFrame=currentFrame;setSelection([]);markDirty();renderAll();toast("Frame deleted",{undo:true});}
  function addLayer(){const nextLayerCount=project.frames[0].layers.length+1;if(nextLayerCount>MAX_LAYERS_PER_FRAME||project.frames.length*nextLayerCount>MAX_FRAME_LAYER_CELLS){toast("Layer limit reached for this project size");return false;}snapshot();const id=makeId("layer");const name=`Layer ${project.frames[0].layers.length+1}`;const groupId=layerNow()?.groupId||null;for(const frame of project.frames){const layer=emptyLayer(name,id);layer.groupId=groupId;frame.layers.push(layer);}selectedLayerId=id;setSelection([]);markDirty(true);renderAll();toast("Layer added");return true;}
  function duplicateLayer(){
    const source=layerNow();if(!source){toast("Choose a layer to duplicate");return;}
    const nextLayerCount=project.frames[0].layers.length+1;if(nextLayerCount>MAX_LAYERS_PER_FRAME||project.frames.length*nextLayerCount>MAX_FRAME_LAYER_CELLS){toast("Layer limit reached for this project size");return;}
    snapshot();const newId=makeId("layer");const newName=`${source.name} copy`;
    for(const frame of project.frames){
      const index=frame.layers.findIndex(layer=>layer.id===source.id);
      if(index<0)throw new Error("Layer order is inconsistent across frames");
      const original=frame.layers[index];const copy=clone(original);copy.id=newId;copy.name=newName;frame.layers.splice(index+1,0,copy);
    }
    selectedLayerId=newId;setSelection([]);markDirty(true);renderAll();toast("Layer duplicated across all frames");
  }
  async function addGroup(){const name=await promptDialog("New layer group name","Character group","Create");if(!name||!name.trim())return;snapshot();const group={id:makeId("group"),name:name.trim(),visible:true,collapsed:false};project.groups.push(group);const selected=layerNow();if(selected)for(const frame of project.frames){const layer=frame.layers.find(x=>x.id===selected.id);if(layer)layer.groupId=group.id;}markDirty(true);renderAll();toast("Layer group created");}
  function moveLayer(layerId,direction){const index=project.frames[currentFrame].layers.findIndex(x=>x.id===layerId),target=index+direction;if(index<0||target<0||target>=project.frames[currentFrame].layers.length)return;snapshot();for(const frame of project.frames){const from=frame.layers.findIndex(x=>x.id===layerId);if(from<0)continue;const [item]=frame.layers.splice(from,1);frame.layers.splice(from+direction,0,item);}markDirty(true);renderAll();}
  function mergeLayerDown(){
    const layers=project.frames[currentFrame].layers,index=layers.findIndex(x=>x.id===selectedLayerId);
    if(index<=0){toast("Choose a layer above another layer");return;}
    const bottom=layers[index-1];
    const allFramesVectorSafe=project.frames.every(frame=>{
      const at=frame.layers[index],below=frame.layers[index-1];
      return at&&below&&(at.blendMode||"source-over")==="source-over"&&(below.blendMode||"source-over")==="source-over"&&(at.opacity??1)===1&&(below.opacity??1)===1&&at.visible===below.visible&&at.groupId===below.groupId&&!at.clipToBelow&&(!at.fx||(!at.fx.blurPx&&(at.fx.brightness??100)===100))&&(!below.fx||(!below.fx.blurPx&&(below.fx.brightness??100)===100))&&!at.rasterCelId&&!below.rasterCelId&&![...at.strokes,...below.strokes].some(st=>st.tool==="eraser");
    });
    snapshot();
    if(allFramesVectorSafe){
      for(const frame of project.frames){const at=frame.layers[index],below=frame.layers[index-1];invalidateLayerBitmap(below);invalidateLayerBitmap(at);below.strokes=below.strokes.concat(at.strokes);frame.layers.splice(index,1);}
      selectedLayerId=bottom.id;setSelection([]);markDirty(true);renderAll();toast("Layers merged down");
      return;
    }
    const mCanvas=document.createElement("canvas");mCanvas.width=W;mCanvas.height=H;
    const mCtx=mCanvas.getContext("2d");
    for(const frame of project.frames){
      const at=frame.layers[index],below=frame.layers[index-1];
      if(!at||!below)continue;
      mCtx.clearRect(0,0,W,H);
      const bBmp=getLayerBitmap(below);
      if(below.visible&&(below.opacity??1)>0){
        mCtx.save();mCtx.globalAlpha=below.opacity??1;mCtx.globalCompositeOperation=below.blendMode||"source-over";
        const bf=buildLayerFilter(below);if(bf!=="none")mCtx.filter=bf;
        mCtx.drawImage(bBmp,0,0);mCtx.restore();
      }
      if(at.visible&&(at.opacity??1)>0){
        let aBmp=getLayerBitmap(at);
        if(at.clipToBelow&&bBmp){
          const clipSurf=ensureScratchSurface("clip");
          clipSurf.context.save();clipSurf.context.globalCompositeOperation="source-over";clipSurf.context.clearRect(0,0,W,H);
          clipSurf.context.drawImage(aBmp,0,0);clipSurf.context.globalCompositeOperation="destination-in";clipSurf.context.drawImage(bBmp,0,0);clipSurf.context.restore();
          aBmp=clipSurf.canvas;
        }
        mCtx.save();mCtx.globalAlpha=at.opacity??1;mCtx.globalCompositeOperation=at.blendMode||"source-over";
        const af=buildLayerFilter(at);if(af!=="none")mCtx.filter=af;
        mCtx.drawImage(aBmp,0,0);mCtx.restore();
      }
      invalidateLayerBitmap(below);invalidateLayerBitmap(at);
      const dataUrl=mCanvas.toDataURL("image/png");
      const baked=document.createElement("canvas");baked.width=W;baked.height=H;baked.getContext("2d").drawImage(mCanvas,0,0);
      fillImageCache.set(dataUrl,baked);
      below.strokes=[{tool:"fill",color:"#000000",size:1,fillImageDataUrl:dataUrl,fillBounds:{x:0,y:0,w:W,h:H},points:[{x:0,y:0},{x:W-1,y:H-1}]}];
      below.opacity=1;below.blendMode="source-over";below.fx={blurPx:0,brightness:100};below.visible=true;
      frame.layers.splice(index,1);
    }
    selectedLayerId=bottom.id;setSelection([]);markDirty(true);renderAll();toast("Layers merged down (rasterized FX/erasers)");
  }
  function setViewAngle(deg){
    viewAngleDeg=((deg%360)+360)%360;
    if(viewAngleDeg>180)viewAngleDeg-=360;
    $("canvasWrap").style.setProperty("--view-angle",viewAngleDeg.toFixed(1)+"deg");
    if($("rotateAngleBtn")){
      const r=Math.round(viewAngleDeg);
      $("rotateAngleBtn").textContent=r+"°";
      $("rotateAngleBtn").classList.toggle("toggle-on",Math.abs(r)>0);
    }
  }
  function toggleRulerGuide(){
    const order=["off","line","ellipse"];
    rulerGuide.mode=order[(order.indexOf(rulerGuide.mode)+1)%order.length];
    if($("rulerBtn")){
      const labels={off:"Ruler: off",line:"Ruler: Line",ellipse:"Ruler: Ellipse"};
      $("rulerBtn").textContent=labels[rulerGuide.mode];
      $("rulerBtn").classList.toggle("toggle-on",rulerGuide.mode!=="off");
    }
    renderStage();
    toast(rulerGuide.mode==="off"?"Ruler guide off":`${rulerGuide.mode==="line"?"Straight line":"Ellipse"} ruler active · drag handles`);
  }
  function applyCanvasViewPan(){
    const wrap=$("canvasWrap");
    if(!wrap)return;
    wrap.style.setProperty("--view-pan-x",viewPanX.toFixed(1)+"px");
    wrap.style.setProperty("--view-pan-y",viewPanY.toFixed(1)+"px");
  }
  function updateZoom(value,anchorClientX=null,anchorClientY=null){
    const next=Math.max(25,Math.min(400,Math.round(Number(value)||100)));
    const wrap=$("canvasWrap"),area=$("stageArea");
    if(wrap&&area&&next!==zoom){
      const box=wrap.getBoundingClientRect(),areaBox=area.getBoundingClientRect(),style=getComputedStyle(area);
      const padL=parseFloat(style.paddingLeft)||0,padR=parseFloat(style.paddingRight)||0;
      const padT=parseFloat(style.paddingTop)||0,padB=parseFloat(style.paddingBottom)||0;
      const viewCenterX=areaBox.left+padL+(area.clientWidth-padL-padR)/2;
      const viewCenterY=areaBox.top+padT+(area.clientHeight-padT-padB)/2;
      const anchorX=Number.isFinite(anchorClientX)?anchorClientX:viewCenterX;
      const anchorY=Number.isFinite(anchorClientY)?anchorClientY:viewCenterY;
      const canvasCenterX=box.left+box.width/2,canvasCenterY=box.top+box.height/2;
      const ratio=next/zoom;
      viewPanX+=(anchorX-canvasCenterX)*(1-ratio);
      viewPanY+=(anchorY-canvasCenterY)*(1-ratio);
    }
    zoom=next;
    $("zoomSlider").value=String(zoom);
    $("zoomLabel").textContent=zoom+"%";
    $("canvasWrap").style.width=`${W*zoom/100}px`;
    $("canvasWrap").style.aspectRatio=`${W}/${H}`;
    applyCanvasViewPan();
  }
  function fitStageZoom(){
    const area=$("stageArea");
    if(!area)return;
    const style=getComputedStyle(area);
    const paddingX=(parseFloat(style.paddingLeft)||0)+(parseFloat(style.paddingRight)||0);
    const paddingY=(parseFloat(style.paddingTop)||0)+(parseFloat(style.paddingBottom)||0);
    const availW=Math.max(160,area.clientWidth-paddingX-4);
    const availH=Math.max(120,area.clientHeight-paddingY-4);
    const fit=Math.max(25,Math.min(400,Math.floor(Math.min(availW/W,availH/H)*100)));
    viewPanX=0;viewPanY=0;applyCanvasViewPan();
    if(fit!==zoom||!$("canvasWrap").style.width)updateZoom(fit);
  }
  function pointFromEvent(e, prevPt=null){
    const r=stage.getBoundingClientRect();
    const penPressure=$("pressureToggle").checked&&e.pointerType==="pen"&&Number.isFinite(e.pressure)&&e.pressure>0;
    const cx=r.left+r.width/2,cy=r.top+r.height/2;
    const dxView=e.clientX-cx,dyView=e.clientY-cy;
    const ang=-viewAngleDeg*Math.PI/180,ca=Math.cos(ang),sa=Math.sin(ang);
    const ux=dxView*ca-dyView*sa,uy=dxView*sa+dyView*ca;
    const cssW=Math.max(1,W*zoom/100),cssH=Math.max(1,H*zoom/100);
    let sx=(ux/cssW+0.5)*W;
    let sy=(uy/cssH+0.5)*H;
    if(viewFlipped)sx=W-sx;
    if(cameraPreviewEnabled){
      const cam=interpolateCameraAt(project.frames,currentFrame);
      if(Math.abs(cam.x)>0.01||Math.abs(cam.y)>0.01||Math.abs(cam.zoom-1)>0.001||Math.abs(cam.rotationDeg)>0.01){
        const dx=(sx-W/2)/(cam.zoom||1),dy=(sy-H/2)/(cam.zoom||1);
        const rad=-(cam.rotationDeg||0)*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
        sx=dx*cos-dy*sin+W/2+cam.x;
        sy=dx*sin+dy*cos+H/2+cam.y;
      }
    }
    const clampedX=Math.max(0,Math.min(W,sx)),clampedY=Math.max(0,Math.min(H,sy));
    let pressure=penPressure?Math.max(.05,Math.min(1,e.pressure)):.5;
    if(!penPressure&&prevPt&&$("velocityTaperToggle")?.checked){
      const now=performance.now();
      pressure=computeVelocityPressure(Math.hypot(clampedX-prevPt.x,clampedY-prevPt.y),now-lastStrokePointTime,prevPt.pressure??.5);
      lastStrokePointTime=now;
    }
    return{x:clampedX,y:clampedY,pressure};
  }
  function translateStroke(stroke,dx,dy){if(stroke.fillBounds){stroke.fillBounds.x+=dx;stroke.fillBounds.y+=dy;}for(const p of stroke.points){p.x+=dx;p.y+=dy;}}
  function hitTestRulerHandle(pt){
    if(rulerGuide.mode==="off")return null;
    if(Math.hypot(pt.x-rulerGuide.cx,pt.y-rulerGuide.cy)<=14)return "center";
    const rad=(rulerGuide.angleDeg||0)*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
    if(rulerGuide.mode==="line"){
      const h1={x:rulerGuide.cx+cos*140,y:rulerGuide.cy+sin*140};
      const h2={x:rulerGuide.cx-cos*140,y:rulerGuide.cy-sin*140};
      if(Math.hypot(pt.x-h1.x,pt.y-h1.y)<=14||Math.hypot(pt.x-h2.x,pt.y-h2.y)<=14)return "major";
    }else if(rulerGuide.mode==="ellipse"){
      const mh={x:rulerGuide.cx+cos*rulerGuide.rx,y:rulerGuide.cy+sin*rulerGuide.rx};
      const nh={x:rulerGuide.cx-sin*rulerGuide.ry,y:rulerGuide.cy+cos*rulerGuide.ry};
      if(Math.hypot(pt.x-mh.x,pt.y-mh.y)<=14)return "major";
      if(Math.hypot(pt.x-nh.x,pt.y-nh.y)<=14)return "minor";
    }
    return null;
  }
  function hitTestSelectionGizmo(box,pt){
    if(!box)return null;
    const rotX=box.x+box.w/2,rotY=box.y-22;
    if(Math.hypot(pt.x-rotX,pt.y-rotY)<=13)return{mode:"rotate"};
    const corners=[
      {key:"nw",x:box.x,y:box.y,anchor:{x:box.x+box.w,y:box.y+box.h}},
      {key:"ne",x:box.x+box.w,y:box.y,anchor:{x:box.x,y:box.y+box.h}},
      {key:"sw",x:box.x,y:box.y+box.h,anchor:{x:box.x+box.w,y:box.y}},
      {key:"se",x:box.x+box.w,y:box.y+box.h,anchor:{x:box.x,y:box.y}},
    ];
    for(const c of corners)if(Math.hypot(pt.x-c.x,pt.y-c.y)<=12)return{mode:"resize",corner:c.key,anchor:c.anchor};
    return null;
  }
  function openInlineTextAt(pt, editIndex = -1){
    const layer=layerNow();if(!layer||!layer.visible)return;
    if(layer.locked){toast("Unlock this layer before editing text");return;}
    const box=$("inlineTextBox"),input=$("inlineTextInput");
    if(!box||!input)return;
    const sx=(pt.x/W)*100,sy=(pt.y/H)*100;
    box.style.left=`${Math.max(4,Math.min(92,sx))}%`;
    box.style.top=`${Math.max(4,Math.min(88,sy))}%`;
    box.classList.remove("hidden");
    inlineTextState={pt:{x:pt.x,y:pt.y},editIndex};
    if(editIndex>=0&&layer.strokes[editIndex]?.tool==="text"){
      const s=layer.strokes[editIndex];
      input.value=s.text||"";
      if(s.fontFamily)textFontFamily=s.fontFamily;
      if(s.fontWeight)textFontWeight=s.fontWeight;
      if(s.fontSize)textFontSize=s.fontSize;
    }else{
      input.value="";
    }
    input.style.font=resolveFontCss(textFontFamily,textFontWeight,Math.max(14,Math.min(36,textFontSize)));
    input.style.color=$("colorInput")?.value||"#202832";
    setTimeout(()=>input.focus(),10);
  }
  function commitInlineText(){
    const box=$("inlineTextBox"),input=$("inlineTextInput");
    if(!box||!input||!inlineTextState)return;
    const val=input.value.trim();
    box.classList.add("hidden");
    const state=inlineTextState;inlineTextState=null;
    if(!val)return;
    const layer=layerNow();if(!layer||!layer.visible||layer.locked)return;
    const fs=Math.max(12,Math.min(140,textFontSize));
    const color=$("colorInput")?.value||"#202832";
    const opacity=Math.max(0.1,Math.min(1,Number($("brushOpacityInput")?.value||100)/100));
    stageCtx.save();
    stageCtx.font=resolveFontCss(textFontFamily,textFontWeight,fs);
    const lines=val.split("\n");
    let maxW=24;
    for(const l of lines){
      const m=stageCtx.measureText(l);
      if(m.width>maxW)maxW=Math.round(m.width);
    }
    stageCtx.restore();
    const lineHeight=Math.round(fs*1.15);
    const totalH=Math.max(lineHeight,lines.length*lineHeight);
    const x1=Math.max(0,Math.min(W-maxW,state.pt.x));
    const y1=Math.max(lineHeight,Math.min(H,state.pt.y));
    snapshot();recordSwatch(color);
    const strokeData={
      tool:"text",
      color,
      size:1,
      opacity,
      fontSize:fs,
      fontFamily:textFontFamily,
      fontWeight:textFontWeight,
      text:val,
      respectAlphaLock:Boolean(layer.alphaLock),
      points:[{x:x1,y:y1},{x:x1+maxW,y:y1-totalH}]
    };
    if(state.editIndex>=0&&state.editIndex<layer.strokes.length){
      layer.strokes[state.editIndex]={...layer.strokes[state.editIndex],...strokeData};
    }else{
      layer.strokes.push(strokeData);
    }
    invalidateLayerBitmap(layer);markDirty();renderAll();
    toast("Placed text · use V to move/rotate");
  }
  function cancelInlineText(){
    const box=$("inlineTextBox");
    if(box)box.classList.add("hidden");
    inlineTextState=null;
  }
  if($("inlineTextOkBtn"))$("inlineTextOkBtn").onclick=commitInlineText;
  if($("inlineTextCancelBtn"))$("inlineTextCancelBtn").onclick=cancelInlineText;
  if($("inlineTextInput")){
    $("inlineTextInput").onkeydown=e=>{
      if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();commitInlineText();}
      else if(e.key==="Escape"){e.preventDefault();cancelInlineText();}
    };
  }
  stage.addEventListener("dblclick",e=>{
    const point=pointFromEvent(e);
    const layer=layerNow();
    if(!layer||layer.locked)return;
    const hit=findStrokeAt(layer,point);
    if(hit>=0&&layer.strokes[hit]?.tool==="text"){
      setSelection([hit]);
      openInlineTextAt(point,hit);
    }
  });
  stage.addEventListener("pointerdown",e=>{
    if(playing)stopPlayback();
    if(typeof dismissQuickstart==="function")dismissQuickstart();
    if(e.button===0&&e.shiftKey&&e.altKey){
      e.preventDefault();stage.setPointerCapture(e.pointerId);
      const r=stage.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
      rotateDrag={startMouseAngle:Math.atan2(e.clientY-cy,e.clientX-cx),startViewAngle:viewAngleDeg};
      return;
    }
    if(e.button===1||(e.button===0&&(activeTool==="pan"||spaceDown))){
      e.preventDefault();
      autoFitZoom=false;
      if(spaceDown)spaceUsedForPan=true;
      stage.setPointerCapture(e.pointerId);
      panDrag={startX:e.clientX,startY:e.clientY,startPanX:viewPanX,startPanY:viewPanY};
      $("canvasWrap").classList.add("panning");
      return;
    }
    if(e.button!==0)return;
    const point=pointFromEvent(e);
    if(activeTool==="eyedropper"){sampleColorAt(point,e.shiftKey);return;}
    if(activeTool==="rig"){
      const frame=project.frames[currentFrame];
      if(!frame.rig||!frame.rig.enabled){frame.rig=createDefaultRigPose(W/2,Math.round(H*0.58));}
      const handleId=hitTestRigHandle(frame.rig,point.x,point.y,20);
      if(!handleId){toast("Drag any joint handle (hip, hands, feet, or head)");return;}
      stage.setPointerCapture(e.pointerId);
      activeRigDrag={handleId,before:historySnapshot(),last:point,moved:false};
      renderStage();return;
    }
    if(activeTool==="reference"){
      stage.setPointerCapture(e.pointerId);
      let ref=selectedReference();
      const nearCorner=(r)=>r&&point.x>=r.x+r.width-12&&point.x<=r.x+r.width+12&&point.y>=r.y+r.height-12&&point.y<=r.y+r.height+12;
      if(!ref||(!nearCorner(ref)&&(point.x<ref.x||point.x>ref.x+ref.width||point.y<ref.y||point.y>ref.y+ref.height)))ref=hitReference(point);
      if(!ref){toast("Select or import a reference image first");return;}
      selectedReferenceId=ref.id;renderReferences();
      if(ref.locked){toast("Reference is locked");renderStage();return;}
      const resizeMode=nearCorner(ref);
      referenceDrag={id:ref.id,mode:resizeMode?"resize":"move",startW:ref.width,startH:ref.height,last:point,moved:false,before:historySnapshot()};
      renderStage();return;
    }
    const rPart=hitTestRulerHandle(point);
    if(rPart&&activeTool!=="select"){
      stage.setPointerCapture(e.pointerId);
      rulerDrag={part:rPart};
      return;
    }
    const layer=layerNow();if(!layer||!layer.visible)return;
    if(activeTool==="text"){openInlineTextAt(point);return;}
    if(activeTool==="wand"){
      if(layer.locked){toast("Unlock this layer before selecting");return;}
      const surf=ensureScratchSurface("sample");
      surf.context.clearRect(0,0,W,H);
      surf.context.drawImage(getLayerBitmap(layer),0,0);
      const imgData=surf.context.getImageData(0,0,W,H);
      const pxIdx=(Math.round(point.y)*W+Math.round(point.x))*4;
      if(imgData.data[pxIdx+3]<5){
        toast("Click on drawn strokes or filled art to select with Magic Wand");
        return;
      }
      const tol=wandTolerance;
      const wandRes=extractMagicWandRegion(imgData.data,W,H,point.x,point.y,tol);
      if(!wandRes||wandRes.pixelCount<2){
        toast("No region matched under pointer");
        return;
      }
      snapshot();
      const cutCanvas=document.createElement("canvas");
      cutCanvas.width=wandRes.width;cutCanvas.height=wandRes.height;
      const cutCtx=cutCanvas.getContext("2d");
      cutCtx.putImageData(new ImageData(wandRes.cutoutRgba,wandRes.width,wandRes.height),0,0);
      const cutUrl=cutCanvas.toDataURL("image/png");
      fillImageCache.set(cutUrl,cutCanvas);

      const remCanvas=document.createElement("canvas");
      remCanvas.width=W;remCanvas.height=H;
      const remCtx=remCanvas.getContext("2d");
      remCtx.putImageData(new ImageData(wandRes.clearedSourceRgba,W,H),0,0);
      const remUrl=remCanvas.toDataURL("image/png");
      fillImageCache.set(remUrl,remCanvas);

      layer.strokes=[
        {
          tool:"fill",color:"#000000",size:1,opacity:1,respectAlphaLock:false,
          fillImageDataUrl:remUrl,fillBounds:{x:0,y:0,w:W,h:H},
          points:[{x:0,y:0},{x:W,y:H}]
        },
        {
          tool:"fill",color:"#000000",size:1,opacity:1,respectAlphaLock:false,
          fillImageDataUrl:cutUrl,fillBounds:{x:wandRes.minX,y:wandRes.minY,w:wandRes.width,h:wandRes.height},
          points:[{x:wandRes.minX,y:wandRes.minY},{x:wandRes.minX+wandRes.width,y:wandRes.minY+wandRes.height}]
        }
      ];
      invalidateLayerBitmap(layer);
      setTool("select");
      setSelection([1]);
      markDirty();
      renderAll();
      toast(`Magic Wand lifted ${wandRes.pixelCount.toLocaleString()} px · Drag gizmo to move/scale/rotate`);
      return;
    }
    if(activeTool==="bucket"){
      if(layer.locked){toast("Unlock this layer before filling");return;}
      const surf=ensureScratchSurface("sample");
      surf.context.clearRect(0,0,W,H);
      const sampleMerged=$("bucketSampleMerged")?$("bucketSampleMerged").checked:true;
      if(sampleMerged)drawFrameInto(surf.context,currentFrame,1,true,false,false);
      else{surf.context.fillStyle=project.canvas.background||"#ffffff";surf.context.fillRect(0,0,W,H);surf.context.drawImage(getLayerBitmap(layer),0,0);}
      const imgData=surf.context.getImageData(0,0,W,H);
      const tol=Number($("bucketTolerance")?.value||28);
      const fillRgba=hexToRgba($("colorInput").value);
      const res=scanlineFloodFill(imgData.data,W,H,point.x,point.y,fillRgba,tol);
      if(!res){toast("Area already filled or empty");return;}
      const boxW=res.maxX-res.minX+1,boxH=res.maxY-res.minY+1;
      const fillCanvas=document.createElement("canvas");fillCanvas.width=boxW;fillCanvas.height=boxH;
      const fCtx=fillCanvas.getContext("2d");
      fCtx.putImageData(new ImageData(res.outRgba,boxW,boxH),0,0);
      const dataUrl=fillCanvas.toDataURL("image/png");
      fillImageCache.set(dataUrl,fillCanvas);
      snapshot();
      recordSwatch($("colorInput").value);
      layer.strokes.push({tool:"fill",color:$("colorInput").value,size:1,respectAlphaLock:Boolean(layer.alphaLock),fillImageDataUrl:dataUrl,fillBounds:{x:res.minX,y:res.minY,w:boxW,h:boxH},points:[{x:res.minX,y:res.minY},{x:res.maxX,y:res.maxY}]});
      invalidateLayerBitmap(layer);markDirty();renderAll();toast(`Filled ${res.filledPixels.toLocaleString()} px`);
      return;
    }
    stage.setPointerCapture(e.pointerId);
    if(activeTool==="lasso"){
      const curBox=selectedStrokeIndices.length?selectionBounds(layer,selectedStrokeIndices):null;
      const gizmo=hitTestSelectionGizmo(curBox,point);
      if(gizmo&&!layer.locked){
        const pivot={x:curBox.x+curBox.w/2,y:curBox.y+curBox.h/2};
        selectionDrag={last:point,before:historySnapshot(),moved:false,indices:[...selectedStrokeIndices],mode:gizmo.mode,corner:gizmo.corner,anchor:gizmo.anchor,pivot,startAngle:Math.atan2(point.y-pivot.y,point.x-pivot.x),bounds:curBox,originals:selectedStrokeIndices.map(i=>clone(layer.strokes[i]))};
        renderStage();return;
      }
      lassoPoints=[point];return;
    }
    if(activeTool==="select"){
      const curBox=selectedStrokeIndices.length?selectionBounds(layer,selectedStrokeIndices):null;
      const gizmo=hitTestSelectionGizmo(curBox,point);
      if(gizmo){
        if(layer.locked){toast("This layer is locked");return;}
        const pivot={x:curBox.x+curBox.w/2,y:curBox.y+curBox.h/2};
        selectionDrag={last:point,before:historySnapshot(),moved:false,indices:[...selectedStrokeIndices],mode:gizmo.mode,corner:gizmo.corner,anchor:gizmo.anchor,pivot,startAngle:Math.atan2(point.y-pivot.y,point.x-pivot.x),bounds:curBox,originals:selectedStrokeIndices.map(i=>clone(layer.strokes[i]))};
        renderStage();return;
      }
      const hit=findStrokeAt(layer,point);
      if(e.shiftKey){if(hit>=0){const next=selectedStrokeIndices.includes(hit)?selectedStrokeIndices.filter(i=>i!==hit):selectedStrokeIndices.concat(hit);setSelection(next);}renderStage();return;}
      const insideSelectedBox=curBox&&point.x>=curBox.x&&point.x<=curBox.x+curBox.w&&point.y>=curBox.y&&point.y<=curBox.y+curBox.h;
      if(hit<0&&!insideSelectedBox){setSelection([]);selectionDrag=null;renderStage();return;}
      if(hit>=0&&!selectedStrokeIndices.includes(hit))setSelection([hit]);
      const box=selectionBounds(layer,selectedStrokeIndices);
      if(layer.locked){toast("This layer is locked");selectionDrag=null;renderStage();return;}
      selectionDrag={last:point,before:historySnapshot(),moved:false,indices:[...selectedStrokeIndices],mode:"move",bounds:box,originals:selectedStrokeIndices.map(i=>clone(layer.strokes[i]))};renderStage();return;
    }
    if(layer.locked){toast("Unlock this layer before drawing");return;}
    setSelection([]);strokeBefore=historySnapshot();
    const startPt=(activeTool==="pencil"||activeTool==="eraser")&&rulerGuide.mode!=="off"?snapPointToRuler(point,rulerGuide):point;
    lastStrokePointTime=performance.now();
    const brushColor=activeTool==="eraser"?"#000000":$("colorInput").value;
    const brushOpacity=Math.max(0.1,Math.min(1,Number($("brushOpacityInput")?.value||100)/100));
    const softness=activeTool==="eraser"?Math.max(0,Math.min(1,Number($("eraserSoftnessInput")?.value||0)/100)):0;
    if(activeTool!=="eraser")recordSwatch(brushColor);
    activeStroke={
      tool:activeTool,
      color:brushColor,
      size:Number($("sizeInput").value),
      opacity:brushOpacity,
      softness,
      brushStyle:activeTool==="pencil"?$("brushPreset").value:"pencil",
      stabilizer:Number($("stabilizerInput").value)/100,
      textureScatter:Number($("textureScatterInput")?.value||0)/100,
      wetMixing:Number($("wetMixingInput")?.value||0)/100,
      dualBrush:$("dualBrushSelect")?.value||"none",
      respectAlphaLock:Boolean(layer.alphaLock&&activeTool!=="eraser"),
      filled:(activeTool==="rectangle"||activeTool==="ellipse")&&$("shapeFill").checked,
      fillColor:$("shapeFillColor").value,
      fillType:$("fillStyle").value,
      fillEndColor:$("fillEndColor").value,
      gradientDirection:$("gradientDirection").value,
      points:[startPt]
    };
    renderStage();
  });
  stage.addEventListener("pointermove",e=>{
    if(rotateDrag){
      const r=stage.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
      const cur=Math.atan2(e.clientY-cy,e.clientX-cx);
      setViewAngle(rotateDrag.startViewAngle+(cur-rotateDrag.startMouseAngle)*180/Math.PI);
      return;
    }
    if(panDrag){viewPanX=panDrag.startPanX+(e.clientX-panDrag.startX);viewPanY=panDrag.startPanY+(e.clientY-panDrag.startY);applyCanvasViewPan();return;}
    const prevPt=activeStroke?.points?.length?activeStroke.points[activeStroke.points.length-1]:null;
    const p=pointFromEvent(e,prevPt);
    if(rulerDrag){
      if(rulerDrag.part==="center"){rulerGuide.cx=p.x;rulerGuide.cy=p.y;}
      else if(rulerDrag.part==="major"){
        const dx=p.x-rulerGuide.cx,dy=p.y-rulerGuide.cy;
        rulerGuide.angleDeg=Math.atan2(dy,dx)*180/Math.PI;
        if(rulerGuide.mode==="ellipse")rulerGuide.rx=Math.max(20,Math.min(W,Math.hypot(dx,dy)));
      }else if(rulerDrag.part==="minor"&&rulerGuide.mode==="ellipse"){
        const rad=(rulerGuide.angleDeg||0)*Math.PI/180;
        const proj=(-(p.x-rulerGuide.cx)*Math.sin(rad)+(p.y-rulerGuide.cy)*Math.cos(rad));
        rulerGuide.ry=Math.max(16,Math.min(H,Math.abs(proj)));
      }
      renderStage();return;
    }
    if(collabSocket&&collabSocket.readyState===WebSocket.OPEN&&performance.now()-lastCursorSentAt>50){
      lastCursorSentAt=performance.now();
      collabSocket.send(JSON.stringify({type:"cursor:move",cursor:{x:p.x,y:p.y,frame:currentFrame}}));
    }
    if(activeRigDrag){
      const rig=project.frames[currentFrame]?.rig;if(!rig)return;
      const h=activeRigDrag.handleId;
      if(h==="hip"){rig.hipX=p.x;rig.hipY=p.y;}
      else if(h==="lHand"){rig.lHandX=p.x;rig.lHandY=p.y;}
      else if(h==="rHand"){rig.rHandX=p.x;rig.rHandY=p.y;}
      else if(h==="lFoot"){rig.lFootX=p.x;rig.lFootY=p.y;}
      else if(h==="rFoot"){rig.rFootX=p.x;rig.rFootY=p.y;}
      else if(h==="head"){rig.leanDeg=Math.max(-45,Math.min(45,(p.x-rig.hipX)*0.45));rig.headTiltDeg=Math.max(-35,Math.min(35,(p.x-rig.hipX)*0.25));}
      activeRigDrag.moved=true;renderStage();return;
    }
    if(referenceDrag){
      const ref=project.references.find(item=>item.id===referenceDrag.id);if(!ref)return;
      if(referenceDrag.mode==="resize"){
        let nw=Math.max(12,Math.min(1920,p.x-ref.x)),nh=Math.max(12,Math.min(1080,p.y-ref.y));
        if(!e.shiftKey){const aspect=referenceDrag.startW/Math.max(1,referenceDrag.startH);nh=Math.max(12,Math.min(1080,nw/aspect));if(nh>1080){nh=1080;nw=Math.min(1920,nh*aspect);}}
        ref.width=Math.round(nw);ref.height=Math.round(nh);referenceDrag.moved=true;renderReferenceProperties();renderStage();return;
      }
      const dx=p.x-referenceDrag.last.x,dy=p.y-referenceDrag.last.y;
      if(Math.hypot(dx,dy)>.05){ref.x+=dx;ref.y+=dy;referenceDrag.last=p;referenceDrag.moved=true;renderReferenceProperties();renderStage();}return;
    }
    if(lassoPoints){const last=lassoPoints[lassoPoints.length-1];if(Math.hypot(p.x-last.x,p.y-last.y)>2)lassoPoints.push(p);renderStage();return;}
    if(selectionDrag){
      const layer=layerNow();if(!layer)return;
      const dx=p.x-selectionDrag.last.x,dy=p.y-selectionDrag.last.y;
      if(Math.hypot(dx,dy)>.08){
        if(selectionDrag.mode==="rotate"&&selectionDrag.pivot){
          const deltaRad=Math.atan2(p.y-selectionDrag.pivot.y,p.x-selectionDrag.pivot.x)-selectionDrag.startAngle;
          const deltaDeg=deltaRad*180/Math.PI;
          selectionDrag.indices.forEach((index,k)=>{
            const current=layer.strokes[index],original=selectionDrag.originals[k];
            if(!current||!original)return;
            current.points=transformStrokePoints(original.points,selectionDrag.pivot,1,1,deltaRad);
            if(original.tool==="text"||original.tool==="fill")current.rotationDeg=(original.rotationDeg||0)+deltaDeg;
            if(original.fillBounds){
              const oc={x:original.fillBounds.x+original.fillBounds.w/2,y:original.fillBounds.y+original.fillBounds.h/2};
              const rc=rotatePointAroundPivot(oc,selectionDrag.pivot,deltaRad);
              current.fillBounds={x:rc.x-original.fillBounds.w/2,y:rc.y-original.fillBounds.h/2,w:original.fillBounds.w,h:original.fillBounds.h};
            }
          });
        }else if(selectionDrag.mode==="resize"&&selectionDrag.bounds&&selectionDrag.anchor){
          const b=selectionDrag.bounds,anc=selectionDrag.anchor;
          const origW=(selectionDrag.corner==="nw"||selectionDrag.corner==="sw")?-b.w:b.w;
          const origH=(selectionDrag.corner==="nw"||selectionDrag.corner==="ne")?-b.h:b.h;
          const sx=Math.max(0.08,Math.min(8,(p.x-anc.x)/(Math.abs(origW)<1?(origW<0?-1:1):origW)));
          const sy=Math.max(0.08,Math.min(8,(p.y-anc.y)/(Math.abs(origH)<1?(origH<0?-1:1):origH)));
          const scaleUni=Math.sqrt(sx*sy);
          selectionDrag.indices.forEach((index,k)=>{
            const current=layer.strokes[index],original=selectionDrag.originals[k];
            if(!current||!original)return;
            current.points=transformStrokePoints(original.points,anc,sx,sy,0);
            current.size=Math.max(1,Math.min(200,(original.size||5)*scaleUni));
            if(original.tool==="text"&&original.fontSize)current.fontSize=Math.max(10,Math.min(180,Math.round(original.fontSize*sy)));
            if(original.fillBounds){
              const fb=original.fillBounds;
              current.fillBounds={x:anc.x+(fb.x-anc.x)*sx,y:anc.y+(fb.y-anc.y)*sy,w:Math.max(4,fb.w*sx),h:Math.max(4,fb.h*sy)};
            }
          });
        }else{
          selectionDrag.indices.forEach(index=>{const stroke=layer.strokes[index];if(stroke)translateStroke(stroke,dx,dy);});
          selectionDrag.last=p;
        }
        selectionDrag.moved=true;invalidateLayerBitmap(layer);renderStage();
      }
      return;
    }
    if(!activeStroke){
      if(activeTool==="reference"){
        const ref=selectedReference();
        const overCorner=ref&&p.x>=ref.x+ref.width-12&&p.x<=ref.x+ref.width+12&&p.y>=ref.y+ref.height-12&&p.y<=ref.y+ref.height+12;
        stage.style.cursor=overCorner?"nwse-resize":"move";
      }
      if(activeTool==="pencil"||activeTool==="eraser"){hoverPoint=p;renderStage();}
      return;
    }
    const coalesced=typeof e.getCoalescedEvents==="function"?e.getCoalescedEvents():[];const incoming=coalesced.length?coalesced:[e];
    for(const event of incoming){
      const curLast=activeStroke.points[activeStroke.points.length-1];
      let pt=pointFromEvent(event,curLast);
      if(activeStroke.tool==="pencil"||activeStroke.tool==="eraser"){
        if(rulerGuide.mode!=="off")pt=snapPointToRuler(pt,rulerGuide);
        if(Math.hypot(pt.x-curLast.x,pt.y-curLast.y)>.45)activeStroke.points.push(pt);
      }else{
        pt=constrainShapePoint(activeStroke.tool,activeStroke.points[0],pt,e.shiftKey,W,H);
        if(activeStroke.points.length===1)activeStroke.points.push(pt);
        else activeStroke.points[1]=pt;
      }
    }
    renderStage();
  });
  stage.addEventListener("pointerleave",()=>{if(hoverPoint){hoverPoint=null;if(!activeStroke)renderStage();}});
  function finishSelection(){if(!selectionDrag)return;const moved=selectionDrag.moved,before=selectionDrag.before;selectionDrag=null;if(moved){invalidateLayerBitmap(layerNow());recordProjectHistoryChange(undoStack,redoStack,before);pruneReferenceAssetStore();markDirty();renderAll();}else renderStage();updateUndoButtons();}
  function finishLasso(){if(!lassoPoints)return;const polygon=lassoPoints;lassoPoints=null;const layer=layerNow();if(layer&&polygon.length>=3){const selected=[];layer.strokes.forEach((stroke,index)=>{if(strokeInsideLasso(stroke,polygon))selected.push(index);});setSelection(selected);toast(`${selected.length} stroke${selected.length===1?"":"s"} selected`);}renderStage();}
  function finishStroke(){if(rotateDrag){rotateDrag=null;return;}if(rulerDrag){rulerDrag=null;return;}if(panDrag){panDrag=null;$("canvasWrap").classList.remove("panning");return;}if(activeRigDrag){const drag=activeRigDrag;activeRigDrag=null;if(drag.moved){recordProjectHistoryChange(undoStack,redoStack,drag.before);markDirty();renderAll();updateUndoButtons();}else renderStage();return;}if(referenceDrag){const drag=referenceDrag;referenceDrag=null;if(drag.moved){recordProjectHistoryChange(undoStack,redoStack,drag.before);pruneReferenceAssetStore();markDirty(false,false);renderReferences();renderStage();updateUndoButtons();toast(drag.mode==="resize"?"Reference resized":"Reference moved");}return;}if(lassoPoints){finishLasso();return;}if(selectionDrag){finishSelection();return;}if(!activeStroke)return;const layer=layerNow();if(activeStroke.points.length===1&&activeStroke.tool!=="pencil"&&activeStroke.tool!=="eraser")activeStroke=null;else if(layer){if((activeStroke.tool==="pencil"||activeStroke.tool==="eraser")&&activeStroke.stabilizer>0)activeStroke.points=stabilizePoints(activeStroke.points,activeStroke.stabilizer);layer.strokes.push(activeStroke);invalidateLayerBitmap(layer);if(symmetryMode){const mirrored=mirrorStroke(activeStroke,symmetryMode);if(mirrored)layer.strokes.push(mirrored);}if(strokeBefore)recordProjectHistoryChange(undoStack,redoStack,strokeBefore);pruneReferenceAssetStore();markDirty();activeStroke=null;strokeBefore=null;renderAll();}else activeStroke=null;updateUndoButtons();}
  stage.addEventListener("pointerup",finishStroke);stage.addEventListener("pointercancel",finishStroke);stage.addEventListener("lostpointercapture",finishStroke);
  $("importReferenceBtn").onclick=()=>$("referenceFileInput").click();
  $("referenceFileInput").onchange=async e=>{const file=e.target.files?.[0];if(file)await importReferenceFile(file);e.target.value="";};
  function bindReferenceNumber(inputId,key,min,max){$(inputId).addEventListener("change",()=>{const ref=selectedReference();if(!ref)return;const value=Number($(inputId).value);if(!Number.isFinite(value)){renderReferenceProperties();return;}snapshot();ref[key]=Math.max(min,Math.min(max,value));markDirty(false,false);renderReferenceProperties();renderStage();});}
  bindReferenceNumber("referenceX","x",-960,1920);bindReferenceNumber("referenceY","y",-540,1080);bindReferenceNumber("referenceWidth","width",1,1920);bindReferenceNumber("referenceHeight","height",1,1080);
  $("referenceOpacity").onchange=()=>{const ref=selectedReference();if(!ref)return;snapshot();ref.opacity=Number($("referenceOpacity").value)/100;markDirty(false,false);renderReferenceProperties();renderStage();};
  $("referenceFlipX").onchange=()=>{const ref=selectedReference();if(!ref)return;snapshot();ref.flipX=$("referenceFlipX").checked;markDirty(false,false);renderStage();};
  $("fitReferenceBtn").onclick=()=>{const ref=selectedReference();if(!ref)return;snapshot();fitReference(ref);markDirty(false,false);renderReferenceProperties();renderStage();};
  $("deleteReferenceBtn").onclick=()=>{const ref=selectedReference();if(ref)removeReference(ref.id);};
  function deleteSelectedStroke(){const layer=layerNow();if(!layer||!selectedStrokeIndices.length){toast("Select strokes first");return;}if(layer.locked){toast("Layer is locked");return;}snapshot();[...selectedStrokeIndices].sort((a,b)=>b-a).forEach(i=>layer.strokes.splice(i,1));invalidateLayerBitmap(layer);setSelection([]);markDirty();renderAll();toast("Selection deleted",{undo:true});}
  function duplicateSelectedStroke(){const layer=layerNow();if(!layer||!selectedStrokeIndices.length){toast("Select strokes first");return;}if(layer.locked){toast("Layer is locked");return;}snapshot();const copies=selectedStrokeIndices.map(i=>clone(layer.strokes[i]));copies.forEach(copy=>translateStroke(copy,14,14));const start=layer.strokes.length;layer.strokes.push(...copies);invalidateLayerBitmap(layer);setSelection(copies.map((_,i)=>start+i));markDirty();renderAll();toast(`${copies.length} stroke${copies.length===1?"":"s"} duplicated`);}
  function flipSelectedStrokes(axis){
    const layer=layerNow();if(!layer||!selectedStrokeIndices.length){toast("Select strokes first");return;}
    if(layer.locked){toast("Layer is locked");return;}
    const box=selectionBounds(layer,selectedStrokeIndices);if(!box)return;
    const cx=box.x+box.w/2,cy=box.y+box.h/2;
    snapshot();
    for(const idx of selectedStrokeIndices){
      const stroke=layer.strokes[idx];if(!stroke)continue;
      for(const pt of stroke.points){if(axis==="h")pt.x=2*cx-pt.x;else pt.y=2*cy-pt.y;}
    }
    invalidateLayerBitmap(layer);markDirty();renderAll();
    toast(axis==="h"?"Flipped horizontally":"Flipped vertically");
  }
  function recolorSelectedStrokes(){
    const layer=layerNow();if(!layer||!selectedStrokeIndices.length){toast("Select strokes first");return;}
    if(layer.locked){toast("Layer is locked");return;}
    const color=$("colorInput").value;
    snapshot();
    for(const idx of selectedStrokeIndices){const st=layer.strokes[idx];if(st&&st.tool!=="eraser")st.color=color;}
    recordSwatch(color);invalidateLayerBitmap(layer);markDirty();renderAll();toast("Applied brush colour");
  }
  function resizeSelectedStrokesToBrush(){
    const layer=layerNow();if(!layer||!selectedStrokeIndices.length){toast("Select strokes first");return;}
    if(layer.locked){toast("Layer is locked");return;}
    const size=Math.max(1,Math.min(200,Number($("sizeInput").value)||5));
    snapshot();
    for(const idx of selectedStrokeIndices){const st=layer.strokes[idx];if(st)st.size=size;}
    invalidateLayerBitmap(layer);markDirty();renderAll();toast(`Stroke size set to ${size} px`);
  }
  function copySelectedStrokes(){const layer=layerNow();if(!layer||!selectedStrokeIndices.length){toast("Select strokes to copy");return;}strokeClipboard=selectedStrokeIndices.map(i=>clone(layer.strokes[i]));toast(`${strokeClipboard.length} stroke${strokeClipboard.length===1?"":"s"} copied`);}
  function pasteStrokes(){const layer=layerNow();if(!layer||!strokeClipboard.length){toast("Clipboard is empty");return;}if(layer.locked){toast("Layer is locked");return;}snapshot();const copies=strokeClipboard.map(st=>{const c=clone(st);translateStroke(c,18,18);return c;});const start=layer.strokes.length;layer.strokes.push(...copies);invalidateLayerBitmap(layer);setSelection(copies.map((_,i)=>start+i));markDirty();renderAll();toast("Pasted");}

  function toggleViewFlip(){
    viewFlipped=!viewFlipped;
    $("canvasWrap").classList.toggle("view-flipped",viewFlipped);
    if($("flipViewBtn")){$("flipViewBtn").classList.toggle("toggle-on",viewFlipped);$("flipViewBtn").textContent=viewFlipped?"Flip: ON":"Flip View";}
    if(typeof renderContextBar==="function")renderContextBar();
    if(radialPaletteOpen)syncRadialPaletteState();
    toast(viewFlipped?"View flipped horizontally":"View reset");
  }
  function toggleFocusMode(force){
    focusMode=typeof force==="boolean"?force:!focusMode;
    document.body.classList.toggle("focus-mode",focusMode);
    if($("focusModeBtn"))$("focusModeBtn").classList.toggle("toggle-on",focusMode);
    syncFocusHud();
    if(typeof renderContextBar==="function")renderContextBar();
    requestAnimationFrame(()=>{if(autoFitZoom)fitZoomToWindow();});
  }
  let topbarCollapsed=false;
  function toggleTopbar(force){
    topbarCollapsed=typeof force==="boolean"?force:!topbarCollapsed;
    document.body.classList.toggle("topbar-collapsed",topbarCollapsed);
    if($("toggleTopbarBtn")){$("toggleTopbarBtn").textContent=window.innerWidth<=380?(topbarCollapsed?"Show":"Top"):(topbarCollapsed?"▼ Show Top Bar":"▲ Top Bar");$("toggleTopbarBtn").classList.toggle("toggle-on",topbarCollapsed);}
    requestAnimationFrame(()=>{if(autoFitZoom)fitZoomToWindow();});
  }
  let timelineCollapsed=false;
  function toggleTimelineCollapse(force){
    timelineCollapsed=typeof force==="boolean"?force:!timelineCollapsed;
    document.body.classList.toggle("timeline-collapsed",timelineCollapsed);
    if($("toggleTimelineCollapseBtn")){$("toggleTimelineCollapseBtn").textContent=timelineCollapsed?"▲ Timeline":"▼ Timeline";$("toggleTimelineCollapseBtn").classList.toggle("toggle-on",timelineCollapsed);}
    requestAnimationFrame(()=>{if(autoFitZoom)fitZoomToWindow();});
  }
  function closeAllPopovers(){
    document.querySelectorAll(".menu-popover.open").forEach(p=>p.classList.remove("open"));
    document.querySelectorAll(".menu-btn.open").forEach(b=>{b.classList.remove("open");b.setAttribute("aria-expanded","false");});
    if($("onionPopover"))$("onionPopover").classList.remove("open");
    if($("stageViewGroup"))$("stageViewGroup").classList.remove("open");
  }
  function openAnchoredPopover(btn,popover){
    const wasOpen=popover.classList.contains("open");
    closeAllPopovers();
    if(wasOpen)return;
    popover.classList.add("open");
    if(btn.classList.contains("menu-btn")){btn.classList.add("open");btn.setAttribute("aria-expanded","true");}
    const rect=btn.getBoundingClientRect();
    const popW=popover.offsetWidth||220;
    const left=Math.max(8,Math.min(window.innerWidth-popW-8,rect.right-popW));
    const top=Math.min(window.innerHeight-(popover.offsetHeight||180)-8,rect.bottom+6);
    popover.style.left=left+"px";
    popover.style.top=Math.max(8,top)+"px";
  }
  for(const [btnId,popId] of [["fileMenuBtn","fileMenuPopover"],["studioMenuBtn","studioMenuPopover"],["exportMenuBtn","exportMenuPopover"]]){
    if($(btnId)&&$(popId)){
      $(btnId).onclick=e=>{e.stopPropagation();openAnchoredPopover($(btnId),$(popId));};
      $(popId).querySelectorAll("[role='menuitem']").forEach(item=>item.addEventListener("click",()=>closeAllPopovers()));
    }
  }
  if($("stageViewBtn"))$("stageViewBtn").onclick=e=>{
    e.stopPropagation();
    const grp=$("stageViewGroup");
    if(!grp)return;
    const wasOpen=grp.classList.contains("open");
    closeAllPopovers();
    if(!wasOpen)grp.classList.add("open");
  };
  document.addEventListener("pointerdown",e=>{
    const t=e.target;
    if(!(t instanceof Element))return;
    if(t.closest(".menu-popover")||t.closest(".menu-btn")||t.closest("#onionPopover")||t.closest("#onionConfigBtn")||t.closest("#stageViewGroup")||t.closest("#stageViewBtn"))return;
    closeAllPopovers();
  });
  function applyTheme(theme){
    const isLight=theme==="light";
    document.body.classList.toggle("theme-light",isLight);
    const meta=document.querySelector('meta[name="theme-color"]');
    if(meta)meta.setAttribute("content",isLight?"#edf1f6":"#10151d");
    const lbl=$("themeToggleBtn")?.querySelector("span");
    if(lbl)lbl.textContent=isLight?"Theme: Light":"Theme: Dark";
    try{localStorage.setItem(THEME_KEY,isLight?"light":"dark");}catch(_){}
    drawAudioWaveform();
  }
  try{if(localStorage.getItem(THEME_KEY)==="light")applyTheme("light");}catch(_){}
  if($("themeToggleBtn"))$("themeToggleBtn").onclick=()=>{const next=document.body.classList.contains("theme-light")?"dark":"light";applyTheme(next);};
  function dismissQuickstart(){
    if(quickstartDismissed)return;
    quickstartDismissed=true;
    if($("quickstartCard"))$("quickstartCard").classList.add("hidden");
  }
  function updateQuickstartVisibility(){
    const card=$("quickstartCard");if(!card)return;
    const isAutostart=new URLSearchParams(location.search).get("autostart")==="1";
    const totalStrokes=project.frames.reduce((s,f)=>s+f.layers.reduce((ls,l)=>ls+(l.strokes?.length||0),0),0);
    const show=!quickstartDismissed&&!isAutostart&&project.frames.length===1&&totalStrokes===0&&!$("confirmModal").classList.contains("open");
    card.classList.toggle("hidden",!show);
  }
  if($("quickstartCloseBtn"))$("quickstartCloseBtn").onclick=dismissQuickstart;
  if($("qsBlankBtn"))$("qsBlankBtn").onclick=()=>$("newProjectBtn").click();
  if($("qsSampleBtn"))$("qsSampleBtn").onclick=()=>{dismissQuickstart();$("sampleProjectBtn").click();};
  if($("qsAiBtn"))$("qsAiBtn").onclick=()=>{dismissQuickstart();modals.openAiDirector();};
  if($("qsLibraryBtn"))$("qsLibraryBtn").onclick=()=>{dismissQuickstart();modals.openLibrary();};

  function renderContextBar(){
    const bar=$("contextBar");if(!bar)return;
    bar.innerHTML="";
    const title=({pencil:"Brush",eraser:"Eraser",bucket:"Paint Bucket",select:"Select",lasso:"Lasso",wand:"Magic Wand",eyedropper:"Eyedropper",pan:"Pan",line:"Line",rectangle:"Rectangle",ellipse:"Ellipse",text:"Text",reference:"Reference",rig:"IK Rig"})[activeTool]||activeTool;
    const tag=document.createElement("span");tag.className="ctx-label";tag.textContent=title;bar.append(tag);
    const curHex=$("colorInput")?.value||"#202832";
    const colBtn=document.createElement("button");colBtn.type="button";colBtn.className="ctx-color-btn";colBtn.style.background=curHex;colBtn.title=`Active colour ${curHex}`;colBtn.setAttribute("aria-label","Change brush colour");
    colBtn.onclick=()=>$("colorInput")?.click();
    bar.append(colBtn);
    if(activeTool==="pencil"||activeTool==="eraser"){
      const preSel=document.createElement("select");preSel.className="ctx-preset-select";preSel.setAttribute("aria-label","Brush preset");
      for(const [val,lbl] of [["pencil","Pencil"],["ink","Ink"],["marker","Marker"],["charcoal","Charcoal"],["airbrush","Airbrush"],["nib","Nib"],["smudge","Smudge"]]){
        const opt=document.createElement("option");opt.value=val;opt.textContent=lbl;
        if(($("brushPreset")?.value||"pencil")===val)opt.selected=true;
        preSel.append(opt);
      }
      preSel.onchange=()=>{if($("brushPreset")){$("brushPreset").value=preSel.value;syncPresetPills();}if(activeTool==="eraser")setTool("pencil");};
      const eraBtn=document.createElement("button");eraBtn.type="button";eraBtn.textContent="Eraser (E)";eraBtn.title="Toggle Eraser mode (E)";
      if(activeTool==="eraser")eraBtn.classList.add("toggle-on");
      eraBtn.onclick=()=>toggleEraser();
      bar.append(preSel,eraBtn);
    }
    const sep=document.createElement("span");sep.className="ctx-sep";bar.append(sep);
    if(activeTool==="pencil"||activeTool==="eraser"||activeTool==="line"||activeTool==="rectangle"||activeTool==="ellipse"){
      const szDown=document.createElement("button");szDown.type="button";szDown.textContent="−";szDown.title="Decrease size ([)";szDown.onclick=()=>adjustBrushSize(-2);
      const szOut=document.createElement("span");szOut.className="ctx-val";szOut.textContent=($("sizeInput")?.value||5)+"px";
      const szUp=document.createElement("button");szUp.type="button";szUp.textContent="+";szUp.title="Increase size (])";szUp.onclick=()=>adjustBrushSize(2);
      bar.append(szDown,szOut,szUp);
      if(activeTool==="pencil"&&$("brushPreset")?.value==="smudge"){
        const smBadge=document.createElement("span");smBadge.className="ctx-val";smBadge.style.color="var(--accent)";smBadge.textContent="Smudge: Blend edges";
        bar.append(smBadge);
      }
      const opLbl=document.createElement("label");opLbl.textContent="Opacity";
      const opRng=document.createElement("input");opRng.type="range";opRng.min="10";opRng.max="100";opRng.value=$("brushOpacityInput")?.value||"100";opRng.setAttribute("aria-label","Context brush opacity");
      const opVal=document.createElement("span");opVal.className="ctx-val";opVal.textContent=opRng.value+"%";
      opRng.oninput=()=>{if($("brushOpacityInput")){$("brushOpacityInput").value=opRng.value;$("brushOpacityOutput").textContent=opRng.value+"%";}opVal.textContent=opRng.value+"%";renderBrushPreview();};
      opLbl.append(opRng,opVal);bar.append(opLbl);
      if(activeTool==="eraser"){
        const sfLbl=document.createElement("label");sfLbl.textContent="Soft";
        const sfRng=document.createElement("input");sfRng.type="range";sfRng.min="0";sfRng.max="100";sfRng.value=$("eraserSoftnessInput")?.value||"0";sfRng.setAttribute("aria-label","Context eraser softness");
        const sfVal=document.createElement("span");sfVal.className="ctx-val";sfVal.textContent=sfRng.value+"%";
        sfRng.oninput=()=>{if($("eraserSoftnessInput")){$("eraserSoftnessInput").value=sfRng.value;$("eraserSoftnessOutput").textContent=sfRng.value+"%";}sfVal.textContent=sfRng.value+"%";};
        sfLbl.append(sfRng,sfVal);bar.append(sfLbl);
      }
      if(activeTool==="rectangle"||activeTool==="ellipse"){
        const fillBtn=document.createElement("button");fillBtn.type="button";fillBtn.textContent=$("shapeFill")?.checked?"Fill: ON":"Fill: OFF";if($("shapeFill")?.checked)fillBtn.classList.add("toggle-on");
        fillBtn.onclick=()=>{if($("shapeFill")){$("shapeFill").checked=!$("shapeFill").checked;renderContextBar();}};
        bar.append(fillBtn);
      }
    }else if(activeTool==="text"){
      const fontSel=document.createElement("select");
      fontSel.className="ctx-font-select";
      fontSel.setAttribute("aria-label","Font family");
      fontSel.style.padding="2px 6px";
      fontSel.style.borderRadius="6px";
      fontSel.style.background="var(--panel2)";
      fontSel.style.color="var(--text)";
      fontSel.style.border="1px solid var(--line)";
      fontSel.style.fontSize="11px";
      for(const [fVal,fLbl] of [["sans","Sans-Serif"],["serif","Serif"],["mono","Monospace"],["display","Display"]]){
        const opt=document.createElement("option");opt.value=fVal;opt.textContent=fLbl;
        if(fVal===textFontFamily)opt.selected=true;
        fontSel.append(opt);
      }
      fontSel.onchange=()=>{textFontFamily=fontSel.value;};
      const boldBtn=document.createElement("button");
      boldBtn.type="button";
      boldBtn.textContent=textFontWeight==="700"?"Bold: ON":"Bold: OFF";
      if(textFontWeight==="700")boldBtn.classList.add("toggle-on");
      boldBtn.onclick=()=>{textFontWeight=textFontWeight==="700"?"400":"700";renderContextBar();};
      const fsDown=document.createElement("button");fsDown.type="button";fsDown.textContent="A−";fsDown.title="Smaller text";fsDown.onclick=()=>{textFontSize=Math.max(12,textFontSize-4);renderContextBar();};
      const fsOut=document.createElement("span");fsOut.className="ctx-val";fsOut.textContent=textFontSize+"px";
      const fsUp=document.createElement("button");fsUp.type="button";fsUp.textContent="A+";fsUp.title="Larger text";fsUp.onclick=()=>{textFontSize=Math.min(140,textFontSize+4);renderContextBar();};
      const hint=document.createElement("span");hint.style.color="var(--muted)";hint.textContent="Click canvas for inline text · V to scale/rotate";
      bar.append(fontSel,boldBtn,fsDown,fsOut,fsUp,hint);
    }else if(activeTool==="wand"){
      const tolLbl=document.createElement("label");tolLbl.textContent="Tolerance";
      const tolRng=document.createElement("input");tolRng.type="range";tolRng.min="5";tolRng.max="80";tolRng.value=String(wandTolerance);tolRng.setAttribute("aria-label","Magic wand tolerance");
      const tolVal=document.createElement("span");tolVal.className="ctx-val";tolVal.textContent=String(wandTolerance);
      tolRng.oninput=()=>{wandTolerance=Number(tolRng.value);tolVal.textContent=tolRng.value;};
      tolLbl.append(tolRng,tolVal);
      const hint=document.createElement("span");hint.style.color="var(--muted)";hint.textContent="Click artwork to lift region into selection";
      bar.append(tolLbl,hint);
    }else if(activeTool==="bucket"){
      const tolLbl=document.createElement("label");tolLbl.textContent="Tolerance";
      const tolRng=document.createElement("input");tolRng.type="range";tolRng.min="5";tolRng.max="80";tolRng.value=$("bucketTolerance")?.value||"28";tolRng.setAttribute("aria-label","Context bucket tolerance");
      const tolVal=document.createElement("span");tolVal.className="ctx-val";tolVal.textContent=tolRng.value;
      tolRng.oninput=()=>{if($("bucketTolerance")){$("bucketTolerance").value=tolRng.value;$("bucketTolOutput").textContent=tolRng.value;}tolVal.textContent=tolRng.value;};
      tolLbl.append(tolRng,tolVal);
      const mergeBtn=document.createElement("button");mergeBtn.type="button";const isMerged=$("bucketSampleMerged")?$("bucketSampleMerged").checked:true;
      mergeBtn.textContent=isMerged?"All Layers":"Active Layer";if(isMerged)mergeBtn.classList.add("toggle-on");
      mergeBtn.onclick=()=>{if($("bucketSampleMerged")){$("bucketSampleMerged").checked=!$("bucketSampleMerged").checked;renderContextBar();}};
      bar.append(tolLbl,mergeBtn);
    }else if(activeTool==="select"||activeTool==="lasso"){
      if(selectedStrokeIndices.length){
        const cnt=document.createElement("span");cnt.className="ctx-val";cnt.textContent=`${selectedStrokeIndices.length} sel`;
        const bDup=document.createElement("button");bDup.type="button";bDup.textContent="Duplicate";bDup.onclick=duplicateSelectedStroke;
        const bFh=document.createElement("button");bFh.type="button";bFh.textContent="Flip H";bFh.onclick=()=>flipSelectedStrokes("h");
        const bFv=document.createElement("button");bFv.type="button";bFv.textContent="Flip V";bFv.onclick=()=>flipSelectedStrokes("v");
        const bCol=document.createElement("button");bCol.type="button";bCol.textContent="Recolor";bCol.onclick=recolorSelectedStrokes;
        const bDel=document.createElement("button");bDel.type="button";bDel.className="danger";bDel.textContent="Delete";bDel.onclick=deleteSelectedStroke;
        bar.append(cnt,bDup,bFh,bFv,bCol,bDel);
      }else{
        const hint=document.createElement("span");hint.style.color="var(--muted)";hint.textContent=activeTool==="lasso"?"Draw loop around strokes":"Click or Shift-click strokes";
        bar.append(hint);
      }
    }else if(activeTool==="rig"){
      const bTog=document.createElement("button");bTog.type="button";bTog.textContent=project.frames[currentFrame]?.rig?.enabled?"Rig: ON":"Enable Rig";if(project.frames[currentFrame]?.rig?.enabled)bTog.classList.add("toggle-on");bTog.onclick=()=>$("toggleRigBtn").click();
      const bMir=document.createElement("button");bMir.type="button";bMir.textContent="Mirror Pose";bMir.onclick=()=>$("mirrorRigBtn")?.click();
      const bRes=document.createElement("button");bRes.type="button";bRes.textContent="Reset Pose";bRes.onclick=()=>$("resetRigBtn").click();
      const bAll=document.createElement("button");bAll.type="button";bAll.textContent="Copy All";bAll.onclick=()=>$("copyRigAllBtn").click();
      bar.append(bTog,bMir,bRes,bAll);
    }else if(activeTool==="reference"){
      const bImp=document.createElement("button");bImp.type="button";bImp.textContent="＋ Import";bImp.onclick=()=>$("importReferenceBtn").click();
      const bFit=document.createElement("button");bFit.type="button";bFit.textContent="Fit";bFit.disabled=!selectedReference();bFit.onclick=()=>$("fitReferenceBtn").click();
      bar.append(bImp,bFit);
    }else{
      const hint=document.createElement("span");hint.style.color="var(--muted)";hint.textContent=activeTool==="eyedropper"?"Click canvas to pick colour · Shift-click for shape fill":"Drag stage to pan · Wheel+Ctrl to zoom";
      bar.append(hint);
    }
    if(focusMode){
      const bExit=document.createElement("button");bExit.type="button";bExit.className="primary";bExit.textContent="Exit Focus (Tab)";bExit.onclick=()=>toggleFocusMode(false);
      bar.append(bExit);
    }

  }

  if($("loopInBtn"))$("loopInBtn").onclick=()=>{loopStart=currentFrame;if(loopEnd!==null&&loopEnd<loopStart)loopEnd=loopStart;renderFramesStrip();toast(`Loop start set to frame ${loopStart+1}`);};
  if($("loopOutBtn"))$("loopOutBtn").onclick=()=>{loopEnd=currentFrame;if(loopStart!==null&&loopStart>loopEnd)loopStart=loopEnd;renderFramesStrip();toast(`Loop end set to frame ${loopEnd+1}`);};
  if($("loopResetBtn"))$("loopResetBtn").onclick=()=>{loopStart=null;loopEnd=null;renderFramesStrip();toast("Loop range cleared");};
  if($("waveformCanvas"))$("waveformCanvas").addEventListener("pointerdown",e=>{
    const r=$("waveformCanvas").getBoundingClientRect();
    const ratio=Math.max(0,Math.min(1,(e.clientX-r.left)/Math.max(1,r.width)));
    const idx=Math.round(ratio*Math.max(0,project.frames.length-1));
    selectFrame(idx);playAudioGrainAtFrame(idx);
  });

  $("addGroupBtn").onclick=addGroup;$("duplicateLayerBtn").onclick=duplicateLayer;$("mergeLayerBtn").onclick=mergeLayerDown;
  $("addFrameBtn").onclick=()=>addFrame(false);
  $("duplicateFrameBtn").onclick=()=>selectedFrameIndices.size>1?duplicateSelectedFrames():addFrame(true);
  $("clearFrameBtn").onclick=()=>selectedFrameIndices.size>1?clearLayerOnSelectedFrames():clearActiveLayer();
  $("holdLayerExposureBtn").onclick=()=>{
    const active=layerNow();
    if(!active||active.locked){toast("Choose an unlocked layer to change its held exposure setting");return;}
    const next=!active.holdOnBlankFrame;
    snapshot();
    for(const frame of project.frames){
      const layer=frame.layers.find(item=>item.id===active.id);
      if(layer)layer.holdOnBlankFrame=next;
    }
    markDirty(true);
    renderAll();
    toast(next?"This layer will remain visible on new blank frames":"This layer will be blank on newly inserted frames");
  };
  $("insertWalkCycleBtn").onclick=()=>insertLocomotionCycle("walk");
  $("insertRunCycleBtn").onclick=()=>insertLocomotionCycle("run");
  $("deleteFrameBtn").onclick=()=>selectedFrameIndices.size>1?deleteSelectedFrames():deleteFrame();
  $("moveFrameLeftBtn").onclick=()=>moveFrame(currentFrame,currentFrame-1);$("moveFrameRightBtn").onclick=()=>moveFrame(currentFrame,currentFrame+1);$("addLayerBtn").onclick=addLayer;$("previousFrameBtn").onclick=()=>selectFrame(currentFrame-1);$("nextFrameBtn").onclick=()=>selectFrame(currentFrame+1);
  if($("frameScrubber"))$("frameScrubber").oninput=e=>{const idx=Number(e.target.value);selectFrame(idx);playAudioGrainAtFrame(idx);};
  if($("loopBtn"))$("loopBtn").onclick=()=>{loopPlayback=!loopPlayback;$("loopBtn").classList.toggle("toggle-on",loopPlayback);$("loopBtn").textContent=loopPlayback?"Loop":"Once";};
  $("undoBtn").onclick=undo;$("redoBtn").onclick=redo;
  const ICO_ONION='<svg class="ico" viewBox="0 0 24 24"><circle cx="10" cy="12" r="6"/><circle cx="15" cy="12" r="6"/></svg>';
  const ICO_GRID='<svg class="ico" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></svg>';
  const ICO_SYM='<svg class="ico" viewBox="0 0 24 24"><path d="M12 3v18"/><path d="m8 7-4 5 4 5Z"/><path d="m16 7 4 5-4 5Z"/></svg>';
  $("onionBtn").onclick=()=>{onion=!onion;$("onionBtn").innerHTML=ICO_ONION+(onion?"Onion: on":"Onion: off");$("onionBtn").classList.toggle("toggle-on",onion);syncFocusHud();renderStage();};
  $("onionBtn").addEventListener("contextmenu",e=>{e.preventDefault();if($("onionConfigBtn"))openAnchoredPopover($("onionConfigBtn"),$("onionPopover"));});
  if($("onionConfigBtn"))$("onionConfigBtn").onclick=e=>{e.stopPropagation();openAnchoredPopover($("onionConfigBtn"),$("onionPopover"));};
  const syncOnionConfig=()=>{
    onionBefore=Math.max(0,Math.min(3,Number($("onionBeforeInput")?.value??1)));
    onionAfter=Math.max(0,Math.min(3,Number($("onionAfterInput")?.value??1)));
    onionOpacity=Math.max(0.1,Math.min(0.6,Number($("onionOpacityInput")?.value??24)/100));
    onionRigGhost=$("onionRigGhost")?$("onionRigGhost").checked:true;
    if($("onionBeforeOut"))$("onionBeforeOut").textContent=String(onionBefore);
    if($("onionAfterOut"))$("onionAfterOut").textContent=String(onionAfter);
    if($("onionOpacityOut"))$("onionOpacityOut").textContent=Math.round(onionOpacity*100)+"%";
    if(!onion&&(onionBefore>0||onionAfter>0)){onion=true;$("onionBtn").innerHTML=ICO_ONION+"Onion: on";$("onionBtn").classList.add("toggle-on");}
    syncFocusHud();
    renderStage();
  };
  for(const oid of ["onionBeforeInput","onionAfterInput","onionOpacityInput","onionRigGhost"])if($(oid))$(oid).oninput=syncOnionConfig;
  if($("rulerBtn"))$("rulerBtn").onclick=toggleRulerGuide;
  if($("rotateAngleBtn"))$("rotateAngleBtn").onclick=()=>{setViewAngle(0);toast("Canvas rotation reset");};
  if($("flipViewBtn"))$("flipViewBtn").onclick=toggleViewFlip;
  if($("focusModeBtn"))$("focusModeBtn").onclick=()=>toggleFocusMode();
  if($("focusPrevBtn"))$("focusPrevBtn").onclick=()=>selectFrame(currentFrame-1);
  if($("focusNextBtn"))$("focusNextBtn").onclick=()=>selectFrame(currentFrame+1);
  if($("focusPlayBtn"))$("focusPlayBtn").onclick=()=>{playing?stopPlayback():startPlayback();syncFocusHud();};
  if($("focusOnionBtn"))$("focusOnionBtn").onclick=()=>$("onionBtn")?.click();
  if($("focusExitBtn"))$("focusExitBtn").onclick=()=>toggleFocusMode(false);
  if($("toggleTopbarBtn"))$("toggleTopbarBtn").onclick=()=>toggleTopbar();
  if($("restoreTopbarBtn"))$("restoreTopbarBtn").onclick=()=>toggleTopbar(false);
  if($("toggleTimelineCollapseBtn"))$("toggleTimelineCollapseBtn").onclick=()=>toggleTimelineCollapse();
  if($("shortcutsMenuBtn"))$("shortcutsMenuBtn").onclick=()=>modals.openShortcuts();
  $("gridBtn").onclick=()=>{gridMode=(gridMode+1)%4;const labels=["Grid: off","Grid: thirds","Grid: 48px","Grid: safe"];$("gridBtn").innerHTML=ICO_GRID+labels[gridMode];$("gridBtn").classList.toggle("toggle-on",gridMode>0);renderStage();};
  if($("symmetryBtn"))$("symmetryBtn").onclick=()=>{symmetryMode=(symmetryMode+1)%3;const labels=["Symmetry: off","Symmetry: V","Symmetry: H"];$("symmetryBtn").innerHTML=ICO_SYM+labels[symmetryMode];$("symmetryBtn").classList.toggle("toggle-on",symmetryMode>0);renderStage();};
  function toggleInspector(force){
    if(window.innerWidth<=768){
      const opened=typeof force==="boolean"?force:!$("inspector").classList.contains("mobile-open");
      $("inspector").classList.toggle("mobile-open",opened);
      $("toggleInspectorBtn").setAttribute("aria-expanded",String(opened));
      $("toggleInspectorBtn").textContent=opened?"Close":"Panel";
      $("toggleInspectorBtn").classList.toggle("toggle-on",opened);
      if($("mobInspectorBtn"))$("mobInspectorBtn").classList.toggle("toggle-on",opened);
    }else{
      const collapsed=typeof force==="boolean"?!force:!document.body.classList.contains("inspector-collapsed");
      document.body.classList.toggle("inspector-collapsed",collapsed);
      $("toggleInspectorBtn").setAttribute("aria-expanded",String(!collapsed));
      $("toggleInspectorBtn").textContent=collapsed?"Show Panel":"Inspector";
      $("toggleInspectorBtn").classList.toggle("toggle-on",!collapsed);
      setTimeout(()=>{if(autoFitZoom)fitZoomToWindow();},240);
      toast(collapsed?"Inspector collapsed · Stage expanded":"Inspector opened");
    }
  }
  $("toggleInspectorBtn").onclick=()=>toggleInspector();
  if($("closeInspectorBtn"))$("closeInspectorBtn").onclick=()=>toggleInspector(false);
  if($("mobInspectorBtn"))$("mobInspectorBtn").onclick=()=>toggleInspector();
  if($("toggleInspectorStackBtn"))$("toggleInspectorStackBtn").onclick=()=>{
    const stacked=document.body.classList.toggle("inspector-stacked");
    $("toggleInspectorStackBtn").classList.toggle("toggle-on",stacked);
    toast(stacked?"Inspector in Stacked View":"Inspector in Tabbed View");
  };
  if($("toggleTimelineSizeBtn"))$("toggleTimelineSizeBtn").onclick=()=>{
    const compact=document.body.classList.toggle("timeline-compact");
    $("toggleTimelineSizeBtn").classList.toggle("toggle-on",compact);
    $("toggleTimelineSizeBtn").textContent=compact?"Expand":"Compact";
    requestAnimationFrame(()=>{if(autoFitZoom)fitZoomToWindow();});
  };
  function renderInspectorContext(){
    const box=$("inspectorContextBanner");if(!box)return;
    const frame=project?.frames?.[currentFrame];
    const layer=layerNow();
    const summary=buildContextualInspectorSummary({
      activeTool,
      selectedStrokeCount:selectedStrokeIndices.length,
      hasRigOnFrame:Boolean(frame?.rig?.enabled),
      hasCameraKeyOnFrame:Boolean(frame?.camera?.keyframe),
      audioTrackCount:(project?.audioTracks||[]).length,
      referenceCount:(project?.references||[]).length,
      frameNumber:currentFrame+1,
      frameCount:project?.frames?.length||1,
      activeLayerName:layer?.name||"Layer 1",
      tolerance:activeTool==="wand"?wandTolerance:Number($("bucketTolerance")?.value??28),
    });
    box.innerHTML="";
    const top=document.createElement("div");top.className="inspector-ctx-top";
    const badge=document.createElement("span");badge.className="inspector-ctx-badge";badge.textContent=summary.badge;
    const detail=document.createElement("span");detail.className="inspector-ctx-detail";detail.textContent=summary.detail;
    top.append(badge,detail);
    box.append(top);
    if(summary.actions.length){
      const actRow=document.createElement("div");actRow.className="inspector-ctx-actions";
      for(const act of summary.actions){
        const btn=document.createElement("button");btn.type="button";btn.textContent=act.label;
        btn.onclick=()=>{
          if(act.id==="duplicate-selection")duplicateSelectedStroke();
          else if(act.id==="toggle-rig")$("toggleRigBtn")?.click();
          else if(act.id==="import-reference")$("importReferenceBtn")?.click();
          else if(act.id==="tab-draw")setInspectorTab("draw");
          else if(act.id==="tab-layers")setInspectorTab("layers");
          else if(act.id==="tab-scene")setInspectorTab("scene");
        };
        actRow.append(btn);
      }
      box.append(actRow);
    }
  }
  document.querySelectorAll("#tabScene .section[data-scene-section]").forEach(sec=>{
    const tog=sec.querySelector(".section-toggle");
    if(!tog)return;
    tog.addEventListener("click",()=>{
      const collapsed=sec.classList.toggle("collapsed");
      tog.setAttribute("aria-expanded",String(!collapsed));
    });
  });
  function applyWorkspacePreset(rawId,persist=true,silent=false){
    const preset=resolveWorkspacePreset(rawId);
    activeWorkspace=preset.id;
    if($("workspaceSelect"))$("workspaceSelect").value=preset.id;
    if(focusMode!==preset.focusMode)toggleFocusMode(preset.focusMode);
    if(!preset.focusMode&&window.innerWidth>768){
      const collapsed=!preset.inspectorOpen;
      document.body.classList.toggle("inspector-collapsed",collapsed);
      $("toggleInspectorBtn")?.setAttribute("aria-expanded",String(!collapsed));
      if($("toggleInspectorBtn")){
        $("toggleInspectorBtn").textContent=collapsed?"Show Panel":"Inspector";
        $("toggleInspectorBtn").classList.toggle("toggle-on",!collapsed);
      }
    }
    setInspectorTab(preset.inspectorTab);
    document.body.classList.toggle("inspector-stacked",preset.inspectorStacked);
    if($("toggleInspectorStackBtn"))$("toggleInspectorStackBtn").classList.toggle("toggle-on",preset.inspectorStacked);
    document.body.classList.toggle("timeline-compact",preset.timelineCompact);
    if($("toggleTimelineSizeBtn")){
      $("toggleTimelineSizeBtn").classList.toggle("toggle-on",preset.timelineCompact);
      $("toggleTimelineSizeBtn").textContent=preset.timelineCompact?"Expand":"Compact";
    }
    xsheetOpen=preset.xsheetOpen;
    if($("toggleXSheetBtn"))$("toggleXSheetBtn").classList.toggle("toggle-on",xsheetOpen);
    if($("framesStrip"))$("framesStrip").classList.toggle("hidden",xsheetOpen);
    if($("xsheetPanel"))$("xsheetPanel").classList.toggle("hidden",!xsheetOpen);
    if(xsheetOpen)renderXSheet();
    if(audioStripOpen!==preset.audioStripOpen)toggleAudioStrip(preset.audioStripOpen);
    document.querySelectorAll("#tabScene .section[data-scene-section]").forEach(sec=>{
      const secId=sec.getAttribute("data-scene-section");
      const open=!secId||preset.expandedSceneSections.includes(secId);
      sec.classList.toggle("collapsed",!open);
      const tog=sec.querySelector(".section-toggle");
      if(tog)tog.setAttribute("aria-expanded",String(open));
    });
    if(preset.preferredTool)setTool(preset.preferredTool);
    if(persist){try{localStorage.setItem(WORKSPACE_STORAGE_KEY,preset.id);}catch(_){}}
    renderInspectorContext();
    requestAnimationFrame(()=>{if(autoFitZoom)fitZoomToWindow();});
    if(!silent)toast(`Workspace: ${preset.label}`);
  }
  if($("workspaceSelect"))$("workspaceSelect").onchange=e=>{
    const val=e.target.value;
    applyWorkspacePreset(val==="default"?"animation":val,true,false);
  };
  if($("resetWorkspaceMenuBtn"))$("resetWorkspaceMenuBtn").onclick=()=>applyWorkspacePreset("default",true,false);

  let hsvWheelHue=213, hsvWheelSat=0.36, hsvWheelVal=0.2;
  function renderHsvWheel(){
    const cvs=$("hsvWheelCanvas");if(!cvs)return;
    const ctx=cvs.getContext("2d");const w=cvs.width,h=cvs.height;
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle=hsvToHex(hsvWheelHue,1,1);
    ctx.fillRect(0,0,w,h);
    const satGrad=ctx.createLinearGradient(0,0,w,0);
    satGrad.addColorStop(0,"rgba(255,255,255,1)");
    satGrad.addColorStop(1,"rgba(255,255,255,0)");
    ctx.fillStyle=satGrad;
    ctx.fillRect(0,0,w,h);
    const valGrad=ctx.createLinearGradient(0,0,0,h);
    valGrad.addColorStop(0,"rgba(0,0,0,0)");
    valGrad.addColorStop(1,"rgba(0,0,0,1)");
    ctx.fillStyle=valGrad;
    ctx.fillRect(0,0,w,h);
    const rx=Math.max(5,Math.min(w-5,hsvWheelSat*w));
    const ry=Math.max(5,Math.min(h-5,(1-hsvWheelVal)*h));
    ctx.save();
    ctx.beginPath();ctx.arc(rx,ry,5.5,0,Math.PI*2);ctx.strokeStyle="rgba(0,0,0,.78)";ctx.lineWidth=2.5;ctx.stroke();
    ctx.beginPath();ctx.arc(rx,ry,4.5,0,Math.PI*2);ctx.strokeStyle="#ffffff";ctx.lineWidth=1.6;ctx.stroke();
    ctx.restore();
  }
  function syncHsvFromColor(){
    const hex=($("colorInput")?.value||"#202832").toLowerCase();
    const parsed=hexToHsv(hex);
    if(parsed.s>0.01)hsvWheelHue=parsed.h;
    hsvWheelSat=parsed.s;
    hsvWheelVal=parsed.v;
    if($("hsvHueSlider"))$("hsvHueSlider").value=String(Math.round(hsvWheelHue));
    if($("colorHexOut"))$("colorHexOut").textContent=hex;
    renderHsvWheel();
  }
  const hsvCvs=$("hsvWheelCanvas");
  if(hsvCvs){
    syncHsvFromColor();
    let draggingHsv=false;
    const pickHsv=e=>{
      const rect=hsvCvs.getBoundingClientRect();
      const x=Math.max(0,Math.min(rect.width,e.clientX-rect.left));
      const y=Math.max(0,Math.min(rect.height,e.clientY-rect.top));
      hsvWheelSat=rect.width>0?x/rect.width:0;
      hsvWheelVal=rect.height>0?1-(y/rect.height):0;
      const hex=hsvToHex(hsvWheelHue,hsvWheelSat,hsvWheelVal);
      $("colorInput").value=hex;
      if($("colorHexOut"))$("colorHexOut").textContent=hex;
      renderHsvWheel();
      renderSwatches();renderBrushPreview();
    };
    hsvCvs.addEventListener("pointerdown",e=>{
      draggingHsv=true;
      if(hsvCvs.setPointerCapture)try{hsvCvs.setPointerCapture(e.pointerId);}catch(_){}
      pickHsv(e);
    });
    hsvCvs.addEventListener("pointermove",e=>{if(draggingHsv)pickHsv(e);});
    const finishHsv=()=>{if(draggingHsv){draggingHsv=false;recordSwatch($("colorInput").value);}};
    hsvCvs.addEventListener("pointerup",finishHsv);
    hsvCvs.addEventListener("pointercancel",finishHsv);
  }
  if($("hsvHueSlider")){
    $("hsvHueSlider").oninput=()=>{
      hsvWheelHue=Number($("hsvHueSlider").value)||0;
      const hex=hsvToHex(hsvWheelHue,hsvWheelSat,hsvWheelVal);
      $("colorInput").value=hex;
      if($("colorHexOut"))$("colorHexOut").textContent=hex;
      renderHsvWheel();renderSwatches();renderBrushPreview();
    };
    $("hsvHueSlider").onchange=()=>recordSwatch($("colorInput").value);
  }

  let radialPaletteOpen=false;
  function syncRadialPaletteState(){
    const curHex=($("colorInput")?.value||"#202832").toLowerCase();
    const curPreset=$("brushPreset")?.value||"pencil";
    if($("radialCenterColor"))$("radialCenterColor").style.background=curHex;
    if($("radialSizeOut"))$("radialSizeOut").textContent=($("sizeInput")?.value||5)+" px";
    document.querySelectorAll("#radialPalette .radial-btn").forEach(btn=>{
      const p=btn.dataset.preset,t=btn.dataset.tool,act=btn.dataset.action;
      let on=false;
      if(p)on=activeTool==="pencil"&&curPreset===p;
      else if(t)on=activeTool===t;
      else if(act==="flip")on=viewFlipped;
      else if(act==="onion")on=onion;
      btn.classList.toggle("active",on);
    });
    const swWrap=$("radialSwatches");
    if(swWrap){
      swWrap.innerHTML="";
      for(const hex of recentSwatches.slice(0,8)){
        const sw=document.createElement("button");
        sw.type="button";
        sw.className="radial-swatch"+(hex.toLowerCase()===curHex?" active":"");
        sw.style.background=hex;
        sw.title=`Set colour ${hex}`;
        sw.setAttribute("aria-label",`Quick colour ${hex}`);
        sw.onclick=e=>{
          e.stopPropagation();
          $("colorInput").value=hex;
          if(typeof syncHsvFromColor==="function")syncHsvFromColor();
          renderSwatches();renderBrushPreview();
          if(typeof renderContextBar==="function")renderContextBar();
          syncRadialPaletteState();
        };
        swWrap.append(sw);
      }
    }
  }
  function openRadialPalette(x,y){
    const pal=$("radialPalette");if(!pal)return;
    syncRadialPaletteState();
    const pos=clampRadialPosition(x,y,window.innerWidth,window.innerHeight,132,165,10);
    pal.style.left=`${pos.left}px`;
    pal.style.top=`${pos.top}px`;
    pal.style.display="flex";pal.classList.add("open");radialPaletteOpen=true;
  }
  function closeRadialPalette(){
    const pal=$("radialPalette");if(!pal)return;
    pal.style.display="none";pal.classList.remove("open");radialPaletteOpen=false;
  }
  if($("radialCenterColor"))$("radialCenterColor").onclick=e=>{e.stopPropagation();$("colorInput")?.click();};
  if($("radialSizeDownBtn"))$("radialSizeDownBtn").onclick=e=>{e.stopPropagation();adjustBrushSize(-2);syncRadialPaletteState();};
  if($("radialSizeUpBtn"))$("radialSizeUpBtn").onclick=e=>{e.stopPropagation();adjustBrushSize(2);syncRadialPaletteState();};
  if($("radialResetAngleBtn"))$("radialResetAngleBtn").onclick=e=>{e.stopPropagation();setViewAngle(0);toast("Canvas rotation reset");};
  document.querySelectorAll(".radial-btn, #radialPalette .radial-close-btn").forEach(btn=>{
    btn.onclick=e=>{
      e.stopPropagation();
      const resolved=resolveRadialSelection(btn.dataset.tool,btn.dataset.preset);
      const action=btn.dataset.action;
      if(resolved.tool)setTool(resolved.tool);
      if(resolved.preset&&$("brushPreset")){$("brushPreset").value=resolved.preset;syncPresetPills();}
      if(action==="flip")toggleViewFlip();
      if(action==="onion")$("onionBtn")?.click();
      if(action==="undo")undo();
      if(action==="redo")redo();
      closeRadialPalette();
    };
  });
  stage.addEventListener("contextmenu",e=>{
    e.preventDefault();
    openRadialPalette(e.clientX,e.clientY);
  });
  window.addEventListener("click",()=>{if(radialPaletteOpen)closeRadialPalette();});

  let previousTool="pencil";
  function toggleEraser(){
    if(activeTool!=="eraser"){
      previousTool=activeTool;
      setTool("eraser");
      toast("Eraser (E) active");
    }else{
      setTool(previousTool||"pencil");
      toast(`Switched back to ${previousTool||"pencil"}`);
    }
  }
  function syncPresetPills(){const val=$("brushPreset").value;document.querySelectorAll(".preset-pill").forEach(b=>b.classList.toggle("active",b.dataset.preset===val));renderBrushPreview();if(typeof renderContextBar==="function")renderContextBar();}
  document.querySelectorAll(".preset-pill").forEach(b=>b.addEventListener("click",()=>{$("brushPreset").value=b.dataset.preset;syncPresetPills();}));
  $("brushPreset").onchange=syncPresetPills;
  $("colorInput").oninput=()=>{syncHsvFromColor();renderSwatches();renderBrushPreview();if(typeof renderContextBar==="function")renderContextBar();if(radialPaletteOpen)syncRadialPaletteState();};
  $("colorInput").onchange=()=>recordSwatch($("colorInput").value);
  $("sizeInput").oninput=()=>{$("sizeOutput").textContent=$("sizeInput").value+" px";renderBrushPreview();renderContextBar();};
  if($("brushOpacityInput"))$("brushOpacityInput").oninput=()=>{$("brushOpacityOutput").textContent=$("brushOpacityInput").value+"%";renderBrushPreview();renderContextBar();};
  if($("eraserSoftnessInput"))$("eraserSoftnessInput").oninput=()=>{$("eraserSoftnessOutput").textContent=$("eraserSoftnessInput").value+"%";renderContextBar();};
  $("stabilizerInput").oninput=()=>{$("stabilizerOutput").textContent=$("stabilizerInput").value+"%";renderBrushPreview();};
  if($("textureScatterInput"))$("textureScatterInput").oninput=()=>{$("textureScatterOutput").textContent=$("textureScatterInput").value+"%";renderBrushPreview();};
  if($("wetMixingInput"))$("wetMixingInput").oninput=()=>{$("wetMixingOutput").textContent=$("wetMixingInput").value+"%";renderBrushPreview();};
  $("canvasBackground").onfocus=()=>{if(!backgroundEditing){snapshot();backgroundEditing=true;}};
  $("canvasBackground").onblur=()=>{backgroundEditing=false;};
  $("canvasBackground").oninput=()=>{project.canvas.background=$("canvasBackground").value;markDirty(true);renderBrushPreview();renderStage();};
  $("canvasBackground").onchange=()=>{renderAll();toast("Paper colour updated");};
  $("fillStyle").onchange=()=>{const gradient=$("fillStyle").value==="gradient";$("fillEndColor").disabled=!gradient;$("gradientDirection").disabled=!gradient;};
  $("fillEndColor").disabled=true;$("gradientDirection").disabled=true;
  $("fpsSelect").onchange=()=>{snapshot();project.fps=Number($("fpsSelect").value);markDirty();renderMeta();renderFramesStrip();};
  if($("toggleXSheetBtn"))$("toggleXSheetBtn").onclick=()=>{xsheetOpen=!xsheetOpen;$("toggleXSheetBtn").classList.toggle("toggle-on",xsheetOpen);$("framesStrip").classList.toggle("hidden",xsheetOpen);$("xsheetPanel").classList.toggle("hidden",!xsheetOpen);if(xsheetOpen)renderXSheet();};
  if($("cameraPreviewBtn"))$("cameraPreviewBtn").onclick=()=>{cameraPreviewEnabled=!cameraPreviewEnabled;$("cameraPreviewBtn").classList.toggle("toggle-on",cameraPreviewEnabled);$("cameraPreviewBtn").textContent=cameraPreviewEnabled?"Cam: on":"Cam: off";renderStage();};
  if($("bucketTolerance"))$("bucketTolerance").oninput=()=>{$("bucketTolOutput").textContent=$("bucketTolerance").value;renderContextBar();};
  if($("bucketSampleMerged"))$("bucketSampleMerged").onchange=()=>renderContextBar();
  if($("tweenCount"))$("tweenCount").oninput=()=>{$("tweenCountOutput").textContent=$("tweenCount").value;};
  function tweenToNextFrame(){
    if(playing)stopPlayback();
    if(currentFrame>=project.frames.length-1){toast("Add or select a frame that has a next frame");return false;}
    const count=Math.max(1,Math.min(12,Number($("tweenCount")?.value||3)));
    if(project.frames.length+count>MAX_FRAMES){toast("Frame limit reached");return false;}
    const easing=$("tweenEasing")?.value||"ease-in-out";
    snapshot();
    const frameA=project.frames[currentFrame],frameB=project.frames[currentFrame+1];
    const inserted=[];
    for(let step=1;step<=count;step++){
      const t=step/(count+1);
      const nextLayers=frameA.layers.map((la,idx)=>{
        const lb=frameB.layers[idx]||la;
        return{...clone(la),strokes:tweenStrokes(la.strokes,lb.strokes,t,easing)};
      });
      const nextFrame={duration:1,viseme:frameA.viseme||"rest",layers:nextLayers};
      if(frameA.rig?.enabled||frameB.rig?.enabled){
        const rA=frameA.rig||createDefaultRigPose(W/2,Math.round(H*0.58));
        const rB=frameB.rig||createDefaultRigPose(W/2,Math.round(H*0.58));
        nextFrame.rig=interpolateRigAt(rA,rB,t,easing);
      }
      inserted.push(nextFrame);
    }
    project.frames.splice(currentFrame+1,0,...inserted);
    markDirty(true);renderAll();toast(`Inserted ${count} in-between frames`);return true;
  }
  if($("tweenNextBtn"))$("tweenNextBtn").onclick=tweenToNextFrame;
  if($("resolutionSelect"))$("resolutionSelect").onchange=()=>{
    const [rw,rh]=$("resolutionSelect").value.split("x").map(Number);
    if(!rw||!rh)return;
    snapshot();
    project.canvas.width=rw;project.canvas.height=rh;
    setStageResolution(rw,rh);markDirty(true);renderAll();toast(`Stage resized to ${rw}×${rh}`);
  };
  function updateCurrentCameraKeyframe(partial){
    const frame=project.frames[currentFrame];
    const current=interpolateCameraAt(project.frames,currentFrame);
    frame.camera={...current,...partial,keyframe:true,easing:$("camEasing")?.value||current.easing||"ease-in-out"};
    markDirty(false,false);renderSceneInspectorControls();renderXSheet();renderStage();
  }
  for(const [id,key,scale] of [["camX","x",1],["camY","y",1],["camZoom","zoom",0.01],["camRot","rotationDeg",1]]){
    if($(id)){
      $(id).onpointerdown=()=>{if(!fxSnapshotTaken){snapshot();fxSnapshotTaken=true;}};
      $(id).oninput=()=>updateCurrentCameraKeyframe({[key]:Number($(id).value)*scale});
      $(id).onchange=()=>{fxSnapshotTaken=false;};
    }
  }
  if($("camEasing"))$("camEasing").onchange=()=>{snapshot();updateCurrentCameraKeyframe({});};
  if($("setCamKeyBtn"))$("setCamKeyBtn").onclick=()=>{snapshot();updateCurrentCameraKeyframe({});toast(`Camera keyframe set on frame ${currentFrame+1}`);};
  if($("clearCamKeyBtn"))$("clearCamKeyBtn").onclick=()=>{snapshot();delete project.frames[currentFrame].camera;markDirty();renderSceneInspectorControls();renderXSheet();renderStage();toast("Camera keyframe cleared");};
  if($("toggleRigBtn"))$("toggleRigBtn").onclick=()=>{
    snapshot();
    const f=project.frames[currentFrame];
    if(f.rig?.enabled)f.rig.enabled=false;
    else{f.rig=f.rig?{...f.rig,enabled:true}:createDefaultRigPose(W/2,Math.round(H*0.58));setTool("rig");}
    markDirty();renderAll();
  };
  if($("rigSpringToggle"))$("rigSpringToggle").onchange=()=>{
    snapshot();
    for(const f of project.frames){if(f.rig)f.rig.springEnabled=$("rigSpringToggle").checked;}
    markDirty();renderStage();
  };
  if($("copyRigAllBtn"))$("copyRigAllBtn").onclick=()=>{
    const rig=project.frames[currentFrame]?.rig;
    if(!rig?.enabled){toast("Enable the IK rig on this frame first");return;}
    snapshot();
    for(const f of project.frames){f.rig=clone(rig);}
    markDirty(true);renderAll();toast("Copied IK rig to all frames");
  };
  if($("mirrorRigBtn"))$("mirrorRigBtn").onclick=()=>{
    const f=project.frames[currentFrame];
    if(!f.rig?.enabled){toast("Enable the IK rig on this frame first");return;}
    snapshot();
    f.rig=computeMirroredRigPose(f.rig,W/2);
    markDirty();renderAll();toast("Mirrored IK rig pose");
  };
  if($("resetLayerFxBtn"))$("resetLayerFxBtn").onclick=()=>{
    const sel=layerNow();if(!sel)return;
    snapshot();
    for(const f of project.frames){const l=f.layers.find(x=>x.id===sel.id);if(l){l.fx={blurPx:0,brightness:100};l.opacity=1;}}
    markDirty(true);renderAll();toast(`Reset FX & opacity on "${sel.name}"`);
  };
  if($("resetRigBtn"))$("resetRigBtn").onclick=()=>{
    snapshot();
    project.frames[currentFrame].rig=createDefaultRigPose(W/2,Math.round(H*0.58));
    setTool("rig");markDirty();renderAll();toast("Rig pose reset");
  };
  if($("frameVisemeSelect"))$("frameVisemeSelect").onchange=()=>{
    snapshot();project.frames[currentFrame].viseme=$("frameVisemeSelect").value;markDirty();renderXSheet();renderStage();
  };
  function toggleAudioStrip(force){
    audioStripOpen=typeof force==="boolean"?force:!audioStripOpen;
    document.body.classList.toggle("audio-strip-open",audioStripOpen);
    if($("audioTrackStrip"))$("audioTrackStrip").classList.toggle("hidden",!audioStripOpen);
    if($("toggleAudioStripBtn")){
      $("toggleAudioStripBtn").classList.toggle("toggle-on",audioStripOpen);
      $("toggleAudioStripBtn").setAttribute("aria-expanded",String(audioStripOpen));
    }
    // Audio is a floating panel; opening it must not resize the stage or refit the canvas.
    drawAudioWaveform();
  }
  function assertAudioImportTarget(projectId,trackId,generation,importGeneration=null){
    if(generation!==audioOperationGeneration||(importGeneration!==null&&importGeneration!==audioImportGeneration)||!project||project.project_id!==projectId){
      throw new Error("The active project changed while audio was being prepared. The file was not added.");
    }
    const tracks=project.audioTracks||[];
    if(trackId){
      if(!tracks.some(track=>track.id===trackId)){
        throw new Error("The destination audio track no longer exists. Select it and import again.");
      }
    }else if(tracks.length){
      throw new Error("An audio track was added while the file was being prepared. Select the intended track and import again.");
    }
  }
  function setLoadedAudio(decoded,name,asset,targetTrackId=null){
    let tr=targetTrackId?(project.audioTracks||[]).find(track=>track.id===targetTrackId):null;
    if(targetTrackId&&!tr)throw new Error("The destination audio track no longer exists. Select it and import again.");
    if(!tr){
      if((project.audioTracks||[]).length)throw new Error("The audio track list changed while the file was being prepared. Select the destination track and import again.");
      if(!project.audioTracks)project.audioTracks=[];
      tr={id:"track-1",name,durationSec:decoded.duration,sampleRate:decoded.sampleRate,peaks:[],visemes:[],volume:1,muted:false,offsetFrames:0,trimStartSec:0,trimEndSec:decoded.duration};
      project.audioTracks.push(tr);
      activeTrackId=tr.id;
    }else{
      tr.name=name;tr.durationSec=decoded.duration;tr.sampleRate=decoded.sampleRate;
      tr.trimStartSec=0;tr.trimEndSec=decoded.duration;tr.offsetFrames=0;
    }
    tr.assetId=asset.assetId;
    const ch=decoded.getChannelData(0);
    tr.peaks=extractWaveformPeaks(ch,96);
    tr.visemes=detectVisemesFromSamples(ch,decoded.sampleRate,project.fps,project.frames.length);
    pruneAudioBuffersToCurrentProject();
    audioBuffers.set(asset.assetId,decoded);
    missingAudioTrackIds.delete(tr.id);
    memoryLimitedAudioTrackIds.delete(tr.id);
    syncLoadedAudioBuffer();
    syncLegacyAudio();
    if(!audioStripOpen)toggleAudioStrip(true);
    markDirty(false,false);
    drawAudioWaveform();
    renderFramesStrip();
    renderSceneInspectorControls();
  }
  function playAudioGrainAtFrame(frameIndex){
    if(audioMuted)return;
    const tracks=project?.audioTracks?.length?project.audioTracks:(project?.audio?[project.audio]:[]);
    if(!tracks.length)return;
    const now=performance.now();if(now-lastAudioGrainAt<75)return;
    lastAudioGrainAt=now;
    try{
      if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();
      if(audioCtx.state==="suspended")audioCtx.resume();
      const masterVol=Math.max(0,Math.min(1,Number($("audioVolume")?.value??85)/100));
      if(masterVol<=0)return;
      for(const t of tracks){
        if(t.muted)continue;
        const buf=t.assetId?audioBuffers.get(t.assetId)||null:null;
        if(!buf)continue;
        const sampleTime=audioSampleTimeForFrame(frameIndex,project.frames,project.fps,t);
        if(sampleTime===null)continue;
        const clip=clampAudioClip(t);
        const durationSec=Math.min(0.095,clip.trimEndSec-sampleTime,buf.duration-sampleTime);
        if(durationSec<=0.005)continue;
        const gain=audioCtx.createGain();
        gain.gain.value=Math.max(0,Math.min(1,Number(t.volume??1)))*masterVol;
        const src=audioCtx.createBufferSource();
        src.buffer=buf;
        src.connect(gain);gain.connect(audioCtx.destination);
        src.start(0,sampleTime,durationSec);
      }
    }catch(_){}
  }
  if($("toggleAudioStripBtn"))$("toggleAudioStripBtn").onclick=()=>toggleAudioStrip();
  if($("stripImportAudioBtn"))$("stripImportAudioBtn").onclick=()=>$("audioFileInput").click();
  if($("stripPlaceAtPlayheadBtn"))$("stripPlaceAtPlayheadBtn").onclick=()=>{
    const track=activeTrack();
    if(!track||!(track.durationSec>0)){toast("Import or record audio first");return;}
    const offset=project.frames.slice(0,currentFrame).reduce((sum,frame)=>sum+Math.max(1,frame.duration||1),0);
    snapshot();
    track.offsetFrames=Math.max(-240,Math.min(480,offset));
    syncLegacyAudio();
    markDirty(false,false);
    renderFramesStrip();
    drawAudioWaveform();
    toast("Placed audio at frame "+(offset+1));
  };
  if($("audioFileInput"))$("audioFileInput").onchange=async e=>{
    const file=e.target.files?.[0];if(!file)return;
    const targetProjectId=project.project_id;
    const targetTrackId=activeTrack()?.id||null;
    const operationGeneration=audioOperationGeneration;
    const importGeneration=++audioImportGeneration;
    let savedAssetId=null;
    try{
      if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();
      if(file.size>MAX_AUDIO_ASSET_BYTES)throw new Error("Audio files are limited to 64 MiB per track.");
      if(!file.type.startsWith("audio/")&&!/\.(aac|aif|aiff|flac|m4a|mp3|ogg|opus|wav|webm)$/i.test(file.name))throw new Error("Please choose a supported audio file.");
      const decoded=await audioCtx.decodeAudioData(await file.arrayBuffer());
      if(decoded.length*decoded.numberOfChannels*4>MAX_DECODED_AUDIO_BYTES)throw new Error("Decoded audio exceeds the 96 MiB memory limit for one track.");
      assertAudioImportTarget(targetProjectId,targetTrackId,operationGeneration,importGeneration);
      assertProjectAudioMemoryBudget(decoded,targetTrackId);
      const asset=await createAudioAsset(file,file.name,makeId("audio"));
      assertAudioImportTarget(targetProjectId,targetTrackId,operationGeneration,importGeneration);
      await saveAudioAsset(asset);
      savedAssetId=asset.assetId;
      assertAudioImportTarget(targetProjectId,targetTrackId,operationGeneration,importGeneration);
      snapshot();
      setLoadedAudio(decoded,file.name,asset,targetTrackId);
      savedAssetId=null;
      toast(`Loaded and stored audio "${file.name}"`);
    }catch(err){
      if(savedAssetId){try{await deleteAudioAsset(savedAssetId);}catch(_){}}
      toast("Could not import audio file: "+(err?.message||"unsupported format"));
    }
    e.target.value="";
  };
  if($("recordAudioBtn"))$("recordAudioBtn").onclick=async()=>{
    if(audioRecording&&audioRecorder){
      try{audioRecorder.stop();}catch(_){}
      return;
    }
    if(audioMicRequestPending){
      toast("Microphone permission is already being requested");
      return;
    }
    if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined"){
      toast("Microphone recording is unavailable in this browser");return;
    }
    const targetProjectId=project.project_id;
    const targetTrackId=activeTrack()?.id||null;
    const operationGeneration=audioOperationGeneration;
    let acquiredMicStream=null;
    audioMicRequestPending=true;
    $("recordAudioBtn").disabled=true;
    $("recordAudioBtn").textContent="Requesting…";
    try{
      const micStream=await navigator.mediaDevices.getUserMedia({audio:true});
      acquiredMicStream=micStream;
      try{assertAudioImportTarget(targetProjectId,targetTrackId,operationGeneration);}
      catch(err){micStream.getTracks().forEach(track=>track.stop());acquiredMicStream=null;throw err;}
      audioMicRequestPending=false;
      $("recordAudioBtn").disabled=false;
      const recChunks=[];
      const rec=new MediaRecorder(micStream);
      audioRecorder=rec;audioRecorderStream=micStream;audioRecording=true;
      $("recordAudioBtn").textContent="■ Stop";
      $("recordAudioBtn").classList.add("rec-active");
      rec.ondataavailable=ev=>{if(ev.data&&ev.data.size)recChunks.push(ev.data);};
      rec.onstop=async()=>{
        micStream.getTracks().forEach(t=>t.stop());
        if(audioRecorder===rec){
          audioRecording=false;audioRecorder=null;
          if($("recordAudioBtn")){$("recordAudioBtn").textContent="● Mic";$("recordAudioBtn").classList.remove("rec-active");}
        }
        if(audioRecorderStream===micStream)audioRecorderStream=null;
        let savedAssetId=null;
        try{
          assertAudioImportTarget(targetProjectId,targetTrackId,operationGeneration);
          const blob=new Blob(recChunks,{type:rec.mimeType||"audio/webm"});
          if(!blob.size)return;
          if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();
          if(blob.size>MAX_AUDIO_ASSET_BYTES)throw new Error("Recording exceeds the 64 MiB per-track limit.");
          const decoded=await audioCtx.decodeAudioData(await blob.arrayBuffer());
          if(decoded.length*decoded.numberOfChannels*4>MAX_DECODED_AUDIO_BYTES)throw new Error("Decoded recording exceeds the 96 MiB memory limit for one track.");
          assertAudioImportTarget(targetProjectId,targetTrackId,operationGeneration);
          assertProjectAudioMemoryBudget(decoded,targetTrackId);
          const name=`mic-take-${project.frames.length}f.webm`;
          const asset=await createAudioAsset(blob,name,makeId("audio"));
          assertAudioImportTarget(targetProjectId,targetTrackId,operationGeneration);
          await saveAudioAsset(asset);
          savedAssetId=asset.assetId;
          assertAudioImportTarget(targetProjectId,targetTrackId,operationGeneration);
          snapshot();
          setLoadedAudio(decoded,name,asset,targetTrackId);
          savedAssetId=null;
          toast(`Recorded and stored ${decoded.duration.toFixed(1)}s audio`);
        }catch(err){
          if(savedAssetId){try{await deleteAudioAsset(savedAssetId);}catch(_){}}
          if(operationGeneration===audioOperationGeneration)toast("Could not process mic recording: "+(err?.message||"error"));
        }
      };
      rec.start();
      toast("Recording mic… click Stop when done");
    }catch(err){
      // Release the physical microphone even when MediaRecorder construction
      // or start fails after permission has already been granted.
      if(acquiredMicStream)acquiredMicStream.getTracks().forEach(track=>track.stop());
      // A late permission response from a project that has already been
      // replaced must not reset the controls for a newer recording session.
      if(operationGeneration!==audioOperationGeneration)return;
      audioMicRequestPending=false;
      audioRecording=false;audioRecorder=null;audioRecorderStream=null;
      if($("recordAudioBtn")){
        $("recordAudioBtn").disabled=false;
        $("recordAudioBtn").textContent="● Mic";
        $("recordAudioBtn").classList.remove("rec-active");
      }
      toast("Microphone permission denied or unavailable: "+(err?.message||"error"));
    }
  };
  if($("audioVolume"))$("audioVolume").oninput=()=>{$("audioVolOut").textContent=$("audioVolume").value+"%";};
  if($("stripAudioVolInput")){
    $("stripAudioVolInput").oninput=()=>{
      const tr=activeTrack();if(!tr)return;
      tr.volume=Math.max(0,Math.min(1,Number($("stripAudioVolInput").value)/100));
      if($("stripAudioVolOut"))$("stripAudioVolOut").textContent=$("stripAudioVolInput").value+"%";
    };
    $("stripAudioVolInput").onchange=()=>{snapshot();markDirty(false,false);drawAudioWaveform();};
  }
  const toggleMuteActiveTrack=()=>{
    const tr=activeTrack();
    if(tr){
      snapshot();
      tr.muted=!tr.muted;
      drawAudioWaveform();
      toast(tr.muted?`Muted "${tr.name}"`:`Unmuted "${tr.name}"`);
    }else{
      audioMuted=!audioMuted;drawAudioWaveform();
    }
  };
  if($("stripMuteBtn"))$("stripMuteBtn").onclick=toggleMuteActiveTrack;
  if($("audioOffsetInput"))$("audioOffsetInput").onchange=()=>{
    const tr=activeTrack();if(!tr)return;
    snapshot();tr.offsetFrames=Math.max(-240,Math.min(480,Math.round(Number($("audioOffsetInput").value)||0)));
    syncLegacyAudio();markDirty(false,false);drawAudioWaveform();
  };
  const syncTrimFromInputs=(commit=false)=>{
    const tr=activeTrack();if(!tr)return;
    const dur=Math.max(0.1,tr.durationSec||1);
    let sSec=(Number($("audioTrimStartInput")?.value||0)/100)*dur;
    let eSec=(Number($("audioTrimEndInput")?.value||100)/100)*dur;
    if(sSec>eSec-0.05)sSec=Math.max(0,eSec-0.05);
    tr.trimStartSec=sSec;tr.trimEndSec=eSec;
    syncLegacyAudio();drawAudioWaveform();
    if(commit)markDirty(false,false);
  };
  if($("audioTrimStartInput")){$("audioTrimStartInput").oninput=()=>syncTrimFromInputs(false);$("audioTrimStartInput").onchange=()=>{snapshot();syncTrimFromInputs(true);};}
  if($("audioTrimEndInput")){$("audioTrimEndInput").oninput=()=>syncTrimFromInputs(false);$("audioTrimEndInput").onchange=()=>{snapshot();syncTrimFromInputs(true);};}
  if($("stripRemoveAudioBtn"))$("stripRemoveAudioBtn").onclick=()=>{
    const tr=activeTrack();if(!tr)return;
    stopPlaybackAudio();snapshot();
    missingAudioTrackIds.delete(tr.id);
    memoryLimitedAudioTrackIds.delete(tr.id);
    if(project.audioTracks){
      project.audioTracks=project.audioTracks.filter(x=>x.id!==tr.id);
      activeTrackId=project.audioTracks[0]?.id||null;
    }
    syncLegacyAudio();
    pruneAudioBuffersToCurrentProject();
    syncLoadedAudioBuffer();
    markDirty(false,false);renderFramesStrip();drawAudioWaveform();renderSceneInspectorControls();toast(`Removed audio "${tr.name}"`);
    if(memoryLimitedAudioTrackIds.size)void restoreAudioAssetsForProject(project,activeTrackId);
  };
  if($("timelineWaveformCanvas")){
    const wc=$("timelineWaveformCanvas");
    wc.addEventListener("pointerdown",e=>{
      wc.setPointerCapture(e.pointerId);
      const curTr=activeTrack();
      if(e.shiftKey&&curTr){
        snapshot();
        audioStripDrag={mode:"offset",startX:e.clientX,startOffset:curTr.offsetFrames||0};
        return;
      }
      audioStripDrag={mode:"scrub"};
      const r=wc.getBoundingClientRect(),ratio=Math.max(0,Math.min(1,(e.clientX-r.left)/Math.max(1,r.width)));
      const idx=Math.round(ratio*Math.max(0,project.frames.length-1));
      selectFrame(idx);playAudioGrainAtFrame(idx);
    });
    wc.addEventListener("pointermove",e=>{
      if(!audioStripDrag)return;
      const curTr=activeTrack();
      if(audioStripDrag.mode==="offset"&&curTr){
        const r=wc.getBoundingClientRect();
        const deltaFrames=Math.round(((e.clientX-audioStripDrag.startX)/Math.max(80,r.width))*Math.max(12,project.frames.length));
        curTr.offsetFrames=Math.max(-240,Math.min(480,audioStripDrag.startOffset+deltaFrames));
        syncLegacyAudio();drawAudioWaveform();return;
      }
      const r=wc.getBoundingClientRect(),ratio=Math.max(0,Math.min(1,(e.clientX-r.left)/Math.max(1,r.width)));
      const idx=Math.round(ratio*Math.max(0,project.frames.length-1));
      if(idx!==currentFrame)selectFrame(idx);
      playAudioGrainAtFrame(idx);
    });
    const endStripDrag=()=>{if(audioStripDrag?.mode==="offset")markDirty(false,false);audioStripDrag=null;};
    wc.addEventListener("pointerup",endStripDrag);wc.addEventListener("pointercancel",endStripDrag);
  }
  const runAutoLipSync=()=>{
    if(!loadedAudioBuffer&&!project?.audio?.visemes){toast("Import or record an audio track first");return;}
    snapshot();
    const visemes=loadedAudioBuffer
      ?detectVisemesFromSamples(loadedAudioBuffer.getChannelData(0),loadedAudioBuffer.sampleRate,project.fps,project.frames.length)
      :project.audio.visemes;
    project.frames.forEach((f,i)=>{
      f.viseme=visemes[i]||"rest";
      if(!f.rig)f.rig=createDefaultRigPose(W/2,Math.round(H*0.58));
    });
    markDirty(true);renderAll();toast("Applied automatic lip-sync visemes");
  };
  if($("stripLipSyncBtn"))$("stripLipSyncBtn").onclick=runAutoLipSync;
  function bindLayerFxSlider(id,outId,key,unit){
    if(!$(id))return;
    $(id).onpointerdown=()=>{if(!fxSnapshotTaken){snapshot();fxSnapshotTaken=true;}};
    $(id).oninput=()=>{
      if(!fxSnapshotTaken){snapshot();fxSnapshotTaken=true;}
      const val=Number($(id).value);$(outId).textContent=val+unit;
      const sel=layerNow();
      if(sel){for(const f of project.frames){const l=f.layers.find(x=>x.id===sel.id);if(l){if(!l.fx)l.fx={blurPx:0,brightness:100};l.fx[key]=val;}}renderStage();}
    };
    $(id).onchange=()=>{fxSnapshotTaken=false;markDirty(true);renderLayers();renderFramesStrip();};
  }
  bindLayerFxSlider("layerBlur","layerBlurOutput","blurPx"," px");
  bindLayerFxSlider("layerBrightness","layerBrightnessOutput","brightness","%");
  $("frameExposure").onchange=()=>{if(playing)stopPlayback();const targets=selectedFramesForBatch();const value=Math.max(1,Math.min(48,Math.round(Number($("frameExposure").value)||1)));snapshot();for(const index of targets)project.frames[index].duration=value;$("frameExposure").value=String(value);markDirty();renderMeta();renderFramesStrip();toast("Frame hold set to "+value+"f on "+targets.length+" frame"+(targets.length===1?"":"s"));};
  $("layerOpacity").onpointerdown=()=>{if(!opacitySnapshotTaken){snapshot();opacitySnapshotTaken=true;}};
  $("layerOpacity").oninput=()=>{if(!opacitySnapshotTaken){snapshot();opacitySnapshotTaken=true;}$("opacityOutput").textContent=$("layerOpacity").value+"%";const selected=layerNow(),val=Number($("layerOpacity").value)/100;if(selected){for(const f of project.frames){const l=f.layers.find(x=>x.id===selected.id);if(l)l.opacity=val;}renderStage();}};
  $("layerOpacity").onchange=()=>{opacitySnapshotTaken=false;markDirty(true);renderLayers();renderFramesStrip();};
  function timelineTimeAtFrame(frameIndex){
    const end=Math.max(0,Math.min(project.frames.length,Math.floor(frameIndex)));
    const elapsedFrames=project.frames.slice(0,end).reduce((total,frame)=>total+(frame.duration||1),0);
    return elapsedFrames/Math.max(1,project.fps||12);
  }
  function startPlaybackAudio(rangeStartSec=timelineTimeAtFrame(currentFrame),rangeEndSec=timelineTimeAtFrame(project.frames.length)){
    stopPlaybackAudio();
    if(audioMuted)return;
    const tracks=project?.audioTracks?.length?project.audioTracks:(project?.audio?[project.audio]:[]);
    if(!tracks.length)return;
    try{
      if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();
      if(audioCtx.state==="suspended")audioCtx.resume();
      const masterVol=Math.max(0,Math.min(1,Number($("audioVolume")?.value??85)/100));
      if(masterVol<=0)return;
      const playableTracks=tracks
        .filter(track=>track.assetId&&audioBuffers.has(track.assetId))
        .map((track,index)=>({...track,id:String(track.id||("legacy-audio-"+index))}));
      const byId=new Map(playableTracks.map(track=>[track.id,track]));
      const schedule=buildAudioPlaybackSchedule(playableTracks,project.fps,rangeStartSec,rangeEndSec);
      const audioStartTime=audioCtx.currentTime;
      for(const entry of schedule){
        const track=byId.get(entry.trackId);
        const buf=track?.assetId?audioBuffers.get(track.assetId)||null:null;
        if(!buf)continue;
        const gain=audioCtx.createGain();
        gain.gain.value=entry.volume*masterVol;
        const src=audioCtx.createBufferSource();
        src.buffer=buf;
        src.connect(gain);gain.connect(audioCtx.destination);
        src.start(audioStartTime+entry.timelineStartSec,entry.bufferStartSec,entry.durationSec);
        activeAudioSources.push(src);
      }
    }catch(_){}
  }
  function stopPlaybackAudio(){
    if(activeAudioSources.length){
      activeAudioSources.forEach(s=>{try{s.stop();}catch(_){}});
      activeAudioSources=[];
    }
  }
  function startPlayback(){
    if(playing||project.frames.length<2)return;
    normalizeFrameSelection();
    const {start,end}=clampLoopRange(loopStart,loopEnd,project.frames.length);
    if(currentFrame<start||currentFrame>end)currentFrame=start;
    selectedFrameIndices=new Set([currentFrame]);lastSelectedFrame=currentFrame;playing=true;onion=false;$("onionBtn").innerHTML=ICO_ONION+"Onion: off";$("onionBtn").classList.remove("toggle-on");
    const playbackEndSec=timelineTimeAtFrame(end+1);
    startPlaybackAudio(timelineTimeAtFrame(currentFrame),playbackEndSec);
    let last=performance.now(),accum=0;refreshFrameSelectionPresentation(currentFrame,true);
    const tick=now=>{if(!playing)return;accum+=now-last;last=now;let changed=false,looped=false;const previousFrame=currentFrame;
      const r=clampLoopRange(loopStart,loopEnd,project.frames.length);
      while(accum>=1000/project.fps*(project.frames[currentFrame].duration||1)){
        accum-=1000/project.fps*(project.frames[currentFrame].duration||1);
        if(!loopPlayback&&currentFrame>=r.end){stopPlayback();return;}
        if(currentFrame>=r.end){currentFrame=r.start;looped=true;}
        else currentFrame++;
        changed=true;
      }
      if(changed){
        selectedFrameIndices=new Set([currentFrame]);lastSelectedFrame=currentFrame;setSelection([]);
        renderStage();renderMeta();drawAudioWaveform();refreshFrameSelectionPresentation(previousFrame);
        if(looped)startPlaybackAudio(timelineTimeAtFrame(currentFrame),timelineTimeAtFrame(r.end+1));
      }
      playHandle=requestAnimationFrame(tick);
    };
    $("playBtn").textContent="Ⅱ Pause";if($("mobPlayBtn"))$("mobPlayBtn").textContent="Ⅱ";syncFocusHud();playHandle=requestAnimationFrame(tick);
  }
  function stopPlayback(){playing=false;cancelAnimationFrame(playHandle);stopPlaybackAudio();normalizeFrameSelection();selectedFrameIndices=new Set([currentFrame]);lastSelectedFrame=currentFrame;$("playBtn").textContent="▶ Play";if($("mobPlayBtn"))$("mobPlayBtn").textContent="▶";renderAll();}
  $("playBtn").onclick=()=>playing?stopPlayback():startPlayback();
  if($("mobPlayBtn"))$("mobPlayBtn").onclick=()=>playing?stopPlayback():startPlayback();
  if($("mobUndoBtn"))$("mobUndoBtn").onclick=undo;
  if($("mobRedoBtn"))$("mobRedoBtn").onclick=redo;
  if($("mobSizeDownBtn"))$("mobSizeDownBtn").onclick=()=>adjustBrushSize(-3);
  if($("mobSizeUpBtn"))$("mobSizeUpBtn").onclick=()=>adjustBrushSize(3);
  let autoFitZoom=true;
  function fitZoomToWindow(){fitStageZoom();}
  $("zoomSlider").oninput=e=>{autoFitZoom=false;updateZoom(e.target.value);};
  $("zoomOutBtn").onclick=()=>{autoFitZoom=false;updateZoom(zoom-15);};
  $("zoomInBtn").onclick=()=>{autoFitZoom=false;updateZoom(zoom+15);};
  $("zoomFitBtn").onclick=()=>{autoFitZoom=true;fitZoomToWindow();};
  // Observe layout-owned boxes, not the scrollable Stage viewport itself.
  // Resizing the canvas inside an overflow:auto viewport can toggle its scrollbars
  // and feed back into ResizeObserver indefinitely.
  const stageLayoutResizeObserver = typeof ResizeObserver !== "undefined"
    ? new ResizeObserver(()=>{if(autoFitZoom)fitZoomToWindow();})
    : null;
  if(stageLayoutResizeObserver){
    const centerLayout=$(".center");
    const contextLayout=$("contextBar");
    if(centerLayout)stageLayoutResizeObserver.observe(centerLayout);
    if(contextLayout)stageLayoutResizeObserver.observe(contextLayout);
  }
  window.addEventListener("resize",()=>{if(autoFitZoom)fitZoomToWindow();});
  requestAnimationFrame(()=>{if(autoFitZoom)fitZoomToWindow();});
  $("stageArea").addEventListener("wheel",e=>{
    if(e.ctrlKey||e.metaKey){
      e.preventDefault();
      autoFitZoom=false;
      updateZoom(zoom+(e.deltaY<0?15:-15),e.clientX,e.clientY);
    }
  },{passive:false});
  function validateProject(data: StudioProjectDocument): true {
    return validateStudioProject(data);
  }
  function loadNormalizedProject(rawObj: unknown): void {
    const data=normalizeProject(rawObj);validateProject(data);
    projectSessionGeneration++;
    stopPlayback();stopPlaybackAudio();resetAudioRuntime();setViewAngle(0);
    clearLayerBitmapCache();clearReferenceImageCache();clearRasterArtworkImageCache();referenceAssetStore.clear();registerReferenceAssets(data);
    if(data.canvas?.width&&data.canvas?.height&&(data.canvas.width!==W||data.canvas.height!==H))setStageResolution(data.canvas.width,data.canvas.height);
    project=data;currentFrame=0;selectedFrameIndices=new Set([0]);lastSelectedFrame=0;selectedLayerId=project.frames[0].layers[0].id;selectedReferenceId=null;setSelection([]);
    $("projectName").value=project.name||"Opened project";$("canvasBackground").value=project.canvas.background||"#ffffff";
    undoStack=[];redoStack=[];dirty=false;$("saveStatus").textContent="Project opened";$("saveStatus").classList.remove("unsaved");$("fpsSelect").value=String(project.fps||12);
    persistLocalDraft();renderAll();
    void hydrateRasterArtworkForProject(project);
    void restoreAudioAssetsForProject(project);
  }
  async function restoreAudioAssetsForProject(targetProject,preferredTrackId=null){
    const generation=++audioHydrationGeneration;
    const projectId=targetProject.project_id;
    const tracks=[...(targetProject.audioTracks||[])];
    if(preferredTrackId)tracks.sort((a,b)=>Number(b.id===preferredTrackId)-Number(a.id===preferredTrackId));
    audioBuffers.clear();
    missingAudioTrackIds.clear();
    memoryLimitedAudioTrackIds.clear();
    loadedAudioBuffer=null;
    activeTrackId=preferredTrackId&&tracks.some(track=>track.id===preferredTrackId)?preferredTrackId:tracks[0]?.id||null;
    let missingCount=0,memoryLimitedCount=0,loadedDecodedBytes=0;
    for(const track of tracks){
      if(generation!==audioHydrationGeneration||project?.project_id!==projectId)return;
      if(!(track.durationSec>0))continue;
      if(!track.assetId){
        missingAudioTrackIds.add(track.id);missingCount++;continue;
      }
      if(audioBuffers.has(track.assetId))continue;
      try{
        const asset=await getAudioAsset(track.assetId);
        if(!asset)throw new Error("Stored audio file not found.");
        if(asset.size!==asset.blob.size||asset.size>MAX_AUDIO_ASSET_BYTES)throw new Error("Stored audio file has an invalid size.");
        const checksum=await sha256Blob(asset.blob);
        if(checksum!==asset.sha256)throw new Error("Stored audio file failed its SHA-256 check.");
        if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();
        const decoded=await audioCtx.decodeAudioData(await asset.blob.arrayBuffer());
        if(generation!==audioHydrationGeneration||project?.project_id!==projectId)return;
        const decodedBytes=decodedAudioMemoryBytes(decoded);
        if(!Number.isFinite(decodedBytes)||decodedBytes<=0)throw new Error("Stored audio has invalid decoded sample dimensions.");
        if(decodedBytes>MAX_DECODED_AUDIO_BYTES||decodedBytes>MAX_PROJECT_DECODED_AUDIO_BYTES-loadedDecodedBytes){
          memoryLimitedAudioTrackIds.add(track.id);memoryLimitedCount++;continue;
        }
        audioBuffers.set(track.assetId,decoded);
        loadedDecodedBytes+=decodedBytes;
      }catch(_){
        if(generation!==audioHydrationGeneration||project?.project_id!==projectId)return;
        missingAudioTrackIds.add(track.id);missingCount++;
      }
    }
    if(generation!==audioHydrationGeneration||project?.project_id!==projectId)return;
    const selected=activeTrack();
    loadedAudioBuffer=selected?.assetId?audioBuffers.get(selected.assetId)||null:null;
    drawAudioWaveform();
    const notices=[];
    if(missingCount)notices.push(`${missingCount} audio track${missingCount===1?"":"s"} need relinking. Select each track and use Import.`);
    if(memoryLimitedCount)notices.push(`${memoryLimitedCount} track${memoryLimitedCount===1?" was":"s were"} not decoded because the project 128 MiB audio memory limit was reached. Click a deferred track to prioritize it.`);
    if(notices.length)toast(notices.join(" "));
  }
  function downloadBlob(blob,name){const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
  function audioAssetExtension(name,mimeType){
    const allowed=new Set(["aac","aif","aiff","flac","m4a","mp3","ogg","oga","opus","wav","webm","mp4"]);
    const match=String(name||"").match(/\.([a-z0-9]{1,8})$/i);
    if(match&&allowed.has(match[1].toLowerCase()))return match[1].toLowerCase();
    const byMime={"audio/aac":"aac","audio/flac":"flac","audio/mp4":"m4a","audio/mpeg":"mp3","audio/ogg":"ogg","audio/opus":"opus","audio/wav":"wav","audio/x-wav":"wav","audio/webm":"webm"};
    return byMime[String(mimeType||"").split(";")[0].toLowerCase()]||"audio";
  }
  async function buildPortableProjectPackage(sourceProject: StudioProjectDocument = project){
    const packageProject=clone(sourceProject);
    const projectText=JSON.stringify(packageProject,null,2);
    const projectBlob=new Blob([projectText],{type:"application/json"});
    if(projectBlob.size>MAX_PROJECT_FILE_BYTES)throw new Error("Project data exceeds the 32 MiB JSON safety limit.");
    const entries=[{name:"project.json",blob:projectBlob}];
    const audioAssets=[],includedIds=new Set();
    for(const track of packageProject.audioTracks||[]){
      if(!(track.durationSec>0))continue;
      if(!track.assetId){
        audioAssets.push({trackId:track.id,name:track.name||"Audio track",missing:true,path:null});
        continue;
      }
      if(includedIds.has(track.assetId))continue;
      includedIds.add(track.assetId);
      const asset=await getAudioAsset(track.assetId);
      if(!asset){
        audioAssets.push({assetId:track.assetId,name:track.name||"Audio track",missing:true,path:null});
        continue;
      }
      if(asset.size!==asset.blob.size||asset.size>MAX_AUDIO_ASSET_BYTES)throw new Error(`Audio media "${asset.name}" has an invalid stored size.`);
      if(await sha256Blob(asset.blob)!==asset.sha256)throw new Error(`Audio media "${asset.name}" failed its SHA-256 integrity check. Re-import that track before saving.`);
      const path=`assets/audio/${asset.assetId}.${audioAssetExtension(asset.name,asset.mimeType)}`;
      audioAssets.push({assetId:asset.assetId,name:asset.name,mimeType:asset.mimeType,size:asset.size,sha256:asset.sha256,path});
      entries.push({name:path,blob:asset.blob});
    }
    const artworkAssets=[];
    const includedArtworkIds=new Set();
    for(const metadata of packageProject.rasterAssets||[]){
      if(includedArtworkIds.has(metadata.id))throw new Error("Project contains a duplicate raster artwork asset reference.");
      includedArtworkIds.add(metadata.id);
      const asset=await getRasterArtworkAsset(metadata.id);
      if(!asset)throw new Error("Artwork media \""+metadata.name+"\" is missing from local storage. Re-import it before saving.");
      if(asset.size!==asset.blob.size||asset.size!==metadata.size||asset.sha256!==metadata.sha256||
        asset.mimeType!==metadata.mimeType||asset.width!==metadata.width||asset.height!==metadata.height){
        throw new Error("Artwork media \""+metadata.name+"\" failed its stored metadata check.");
      }
      if(await sha256Blob(asset.blob)!==asset.sha256)throw new Error("Artwork media \""+asset.name+"\" failed its SHA-256 integrity check.");
      const extension=asset.mimeType==="image/webp"?"webp":"png";
      const path="assets/artwork/"+asset.id+"."+extension;
      artworkAssets.push({id:asset.id,name:asset.name,mimeType:asset.mimeType,size:asset.size,sha256:asset.sha256,path});
      entries.push({name:path,blob:asset.blob});
    }
    const manifest={format:"animeforge.project-package",version:2,createdAt:new Date().toISOString(),projectFile:"project.json",audioAssets,artworkAssets};
    entries.push({name:"animeforge-manifest.json",blob:new Blob([JSON.stringify(manifest,null,2)],{type:"application/json"})});
    const blob=await createStoredZip(entries,MAX_PROJECT_PACKAGE_BYTES);
    return {blob,missingAudioCount:audioAssets.filter(asset=>asset.missing).length};
  }
  async function saveProject(){
    const button=$("saveProjectBtn"),originalText=button.textContent;
    button.disabled=true;button.textContent="Packaging…";
    let saveSnapshot=null;
    try{
      project.name=$("projectName").value.trim()||"Untitled animation";
      project.updated_at=new Date().toISOString();
      saveSnapshot=createProjectSaveSnapshot(project,projectEditGeneration,projectSessionGeneration);
      validateProject(saveSnapshot.project);
      const result=await buildPortableProjectPackage(saveSnapshot.project);
      downloadBlob(result.blob,fileSafeName(saveSnapshot.projectName)+".animeforge");
      if(isProjectSaveCurrent(saveSnapshot,project?.project_id,projectEditGeneration,projectSessionGeneration)){
        dirty=false;
        const recovered=persistLocalDraft();
        if(recovered){$("saveStatus").textContent="Portable package downloaded · local backup saved";$("saveStatus").classList.remove("unsaved");}
        else $("saveStatus").classList.add("unsaved");
      }else if(isProjectSaveSessionCurrent(saveSnapshot,project?.project_id,projectSessionGeneration)){
        // The exported file is a consistent earlier snapshot; keep newer edits dirty.
        persistLocalDraft();
      }
      toast(result.missingAudioCount
        ?`Project packaged, but ${result.missingAudioCount} audio track${result.missingAudioCount===1?" is":"s are"} missing media. Relink before sharing.`
        :"Portable AnimeForge project package downloaded.");
    }catch(err){
      if(saveSnapshot&&isProjectSaveSessionCurrent(saveSnapshot,project?.project_id,projectSessionGeneration)){
        $("saveStatus").textContent="Project not saved · fix the reported issue";
        $("saveStatus").classList.add("unsaved");
      }
      toast("Could not package project: "+(err?.message||"unknown error"));
    }finally{
      button.disabled=false;button.textContent=originalText;
    }
  }
  async function importPortableProject(file){
    const entries=await readStoredZip(file,MAX_PROJECT_PACKAGE_BYTES,4096);
    const manifestBytes=entries.get("animeforge-manifest.json");
    const projectBytes=entries.get("project.json");
    if(!manifestBytes||!projectBytes)throw new Error("AnimeForge package is missing its project manifest or project data.");
    if(projectBytes.byteLength>MAX_PROJECT_FILE_BYTES)throw new Error("Project data exceeds the 32 MiB JSON safety limit.");
    const decoder=new TextDecoder("utf-8",{fatal:true});
    const manifest=JSON.parse(decoder.decode(manifestBytes));
    if(manifest?.format!=="animeforge.project-package"||![1,2].includes(manifest.version)||manifest.projectFile!=="project.json"){
      throw new Error("This AnimeForge package version is not supported.");
    }
    if(!Array.isArray(manifest.audioAssets)||manifest.audioAssets.length>4)throw new Error("The package contains an invalid audio asset list.");
    const artworkManifest=manifest.version>=2?manifest.artworkAssets:[];
    if(!Array.isArray(artworkManifest)||artworkManifest.length>MAX_FRAMES)throw new Error("The package contains an invalid raster artwork asset list.");
    const importedProject=normalizeProject(JSON.parse(decoder.decode(projectBytes)));
    validateProject(importedProject);
    const tracks=importedProject.audioTracks||[];
    const trackAssetIds=new Set(tracks.map(track=>track.assetId).filter(Boolean));
    const restoredAssets=[],knownAudioIds=new Set(),knownArtworkIds=new Set();
    const knownPaths=new Set(["project.json","animeforge-manifest.json"]);
    for(const item of manifest.audioAssets){
      if(!item||typeof item!=="object")throw new Error("The package contains invalid audio metadata.");
      if(item.path===null){
        if(item.assetId&&(!/^[a-zA-Z0-9_-]{1,80}$/.test(item.assetId)||!trackAssetIds.has(item.assetId)))throw new Error("The package refers to an unknown audio track.");
        continue;
      }
      if(typeof item.assetId!=="string"||!trackAssetIds.has(item.assetId)||knownAudioIds.has(item.assetId))throw new Error("The package contains an unreferenced or duplicate audio asset.");
      if(!/^[a-zA-Z0-9_-]{1,80}$/.test(item.assetId))throw new Error("The package contains an invalid audio asset ID.");
      const expectedPath="assets/audio/"+item.assetId+"."+audioAssetExtension(item.name,item.mimeType);
      if(item.path!==expectedPath||knownPaths.has(item.path))throw new Error("The package contains an unsafe or duplicate audio path.");
      const bytes=entries.get(item.path);
      if(!bytes||bytes.byteLength!==item.size||bytes.byteLength<=0||bytes.byteLength>MAX_AUDIO_ASSET_BYTES)throw new Error("An audio file is missing or exceeds its 64 MiB limit.");
      const blob=new Blob([bytes],{type:typeof item.mimeType==="string"?item.mimeType:"application/octet-stream"});
      const checksum=await sha256Blob(blob);
      if(checksum!==item.sha256)throw new Error("Audio media failed its SHA-256 check.");
      const now=new Date().toISOString();
      restoredAssets.push({assetId:item.assetId,name:String(item.name||"audio").slice(0,180),mimeType:blob.type||"application/octet-stream",size:blob.size,sha256:checksum,createdAt:now,updatedAt:now,blob});
      knownAudioIds.add(item.assetId);knownPaths.add(item.path);
    }
    for(const track of tracks){
      if(track.assetId&&!manifest.audioAssets.some(item=>item?.assetId===track.assetId))throw new Error("The package omitted audio media metadata for a referenced track.");
    }

    const projectArtwork=new Map((importedProject.rasterAssets||[]).map(asset=>[asset.id,asset]));
    const restoredArtwork=[];
    for(const item of artworkManifest){
      if(!item||typeof item!=="object"||typeof item.id!=="string"||!projectArtwork.has(item.id)||knownArtworkIds.has(item.id)){
        throw new Error("The package contains an unknown, unreferenced or duplicate raster artwork asset.");
      }
      if(!/^[a-zA-Z0-9_-]{1,80}$/.test(item.id))throw new Error("The package contains an invalid raster artwork asset ID.");
      const metadata=projectArtwork.get(item.id);
      const expectedExtension=metadata.mimeType==="image/webp"?"webp":"png";
      const expectedPath="assets/artwork/"+item.id+"."+expectedExtension;
      if(item.path!==expectedPath||knownPaths.has(item.path))throw new Error("The package contains an unsafe or duplicate artwork path.");
      if(item.mimeType!==metadata.mimeType||item.size!==metadata.size||item.sha256!==metadata.sha256){
        throw new Error("The artwork manifest does not match project metadata.");
      }
      const bytes=entries.get(item.path);
      if(!bytes||bytes.byteLength!==item.size||bytes.byteLength<=0||bytes.byteLength>MAX_RASTER_ASSET_BYTES){
        throw new Error("A raster artwork file is missing or exceeds its 16 MiB limit.");
      }
      const blob=new Blob([bytes],{type:item.mimeType});
      const checksum=await sha256Blob(blob);
      if(checksum!==item.sha256)throw new Error("Raster artwork failed its SHA-256 integrity check.");
      const now=new Date().toISOString();
      restoredArtwork.push({...metadata,createdAt:now,updatedAt:now,blob});
      knownArtworkIds.add(item.id);knownPaths.add(item.path);
    }
    for(const asset of importedProject.rasterAssets||[]){
      if(!knownArtworkIds.has(asset.id))throw new Error("The package omitted artwork media for a referenced raster asset.");
    }
    for(const path of entries.keys())if(!knownPaths.has(path))throw new Error("The package contains an unrecognised file: "+path);
    await saveAudioAssets(restoredAssets);
    await saveRasterArtworkAssets(restoredArtwork);
    loadNormalizedProject(importedProject);
    await hydrateRasterArtworkForProject(importedProject);
    toast("Portable project opened. Audio and artwork assets were checked.");
  }
  async function openProjectFile(file){
    if(file.size>MAX_PROJECT_PACKAGE_BYTES)throw new Error("Project file exceeds the 256 MiB package limit.");
    const bytes=new Uint8Array(await file.arrayBuffer());
    const isZip=bytes.length>=4&&bytes[0]===0x50&&bytes[1]===0x4b&&bytes[2]===0x03&&bytes[3]===0x04;
    if(isZip){await importPortableProject(new Blob([bytes]));return;}
    if(bytes.byteLength>MAX_PROJECT_FILE_BYTES)throw new Error("Legacy JSON projects are limited to 32 MiB.");
    const raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    loadNormalizedProject(JSON.parse(raw));
    toast("Legacy JSON project opened. Any audio media not embedded in it must be relinked.");
  }
  function artworkMimeForFile(file){
    const extension=String(file?.name||"").split(".").pop()?.toLowerCase();
    const inferred=extension==="webp"?"image/webp":extension==="png"?"image/png":"";
    const actual=String(file?.type||"").split(";")[0].toLowerCase();
    const mime=actual||inferred;
    if(mime!=="image/png"&&mime!=="image/webp")throw new Error("Only transparent PNG and WebP artwork is supported.");
    if(inferred&&inferred!==mime)throw new Error("The file extension and image format do not match.");
    return mime;
  }
  async function createRasterArtworkAsset(blob: Blob,name: string,mimeType: string){
    if(!(blob instanceof Blob)||blob.size<=0||blob.size>MAX_RASTER_ASSET_BYTES){
      throw new Error("Each artwork image must be between 1 byte and 16 MiB.");
    }
    const bitmap=await createImageBitmap(blob);
    try{
      if(bitmap.width<1||bitmap.height<1||bitmap.width>3840||bitmap.height>2160||bitmap.width*bitmap.height>8294400){
        throw new Error("Artwork dimensions must be within 3840×2160 and 8.29 megapixels.");
      }
      const record=await createRasterArtworkAssetRecord(
        new Blob([blob],{type:mimeType}),
        name,
        makeId("artwork"),
        bitmap.width,
        bitmap.height
      );
      const {blob:storedBlob,createdAt,updatedAt,...metadata}=record;
      return {asset:metadata,record};
    }finally{bitmap.close?.();}
  }
  async function importRasterArtworkSequence(files: File[]){
    if(!files.length)return;
    if(playing)stopPlayback();
    const ordered=sortRasterSequenceFiles(files.map(file=>({
      name:file.name,type:artworkMimeForFile(file),size:file.size,file
    })));
    const heldStill=ordered.length===1;
    const framesAdded=heldStill?0:ordered.length;
    const resultingFrameCount=project.frames.length+framesAdded;
    const layerCount=(project.frames[0]?.layers?.length||0)+1;
    if(resultingFrameCount>MAX_FRAMES)throw new Error("This import would exceed the 2,000-frame project limit.");
    if(layerCount>MAX_LAYERS_PER_FRAME||resultingFrameCount*layerCount>MAX_FRAME_LAYER_CELLS){
      throw new Error("This import would exceed the current frame/layer safety limit.");
    }
    const assets: RasterArtworkAsset[]=[];
    const records=[];
    let incomingBytes=0;
    let incomingPixels=0;
    const existingBytes=(project.rasterAssets||[]).reduce((sum,item)=>sum+(item.size||0),0);
    const existingPixels=(project.rasterAssets||[]).reduce((sum,item)=>sum+(item.width||0)*(item.height||0),0);
    for(let i=0;i<ordered.length;i++){
      const file=ordered[i].file;
      const created=await createRasterArtworkAsset(file,file.name,ordered[i].type);
      incomingBytes+=created.record.size;
      incomingPixels+=created.asset.width*created.asset.height;
      if(existingBytes+incomingBytes>MAX_PROJECT_RASTER_BYTES){
        throw new Error("Raster artwork exceeds the 128 MiB project artwork budget.");
      }
      if(existingPixels+incomingPixels>MAX_PROJECT_RASTER_PIXELS){
        throw new Error("Raster artwork exceeds the 80 megapixel decoded project limit.");
      }
      assets.push(created.asset);
      records.push(created.record);
    }
    const layerId=makeId("layer");
    const selectedGroupId=layerNow()?.groupId||null;
    const nextProject=clone(project);
    nextProject.rasterAssets=nextProject.rasterAssets||[];
    nextProject.rasterCels=nextProject.rasterCels||[];
    nextProject.rasterAssets.push(...assets);
    const rasterLayer=emptyLayer(heldStill?"Imported Artwork":"AI Artwork Sequence",layerId);
    rasterLayer.groupId=selectedGroupId;
    rasterLayer.holdOnBlankFrame=heldStill;
    for(const frame of nextProject.frames)frame.layers.push(clone(rasterLayer));
    const makeCel=(asset: RasterArtworkAsset): RasterCel=>{
      const scale=Math.min(1,W*.9/asset.width,H*.9/asset.height);
      const drawWidth=Math.max(1,Math.round(asset.width*scale));
      const drawHeight=Math.max(1,Math.round(asset.height*scale));
      return {
        id:makeId("cel"),assetId:asset.id,
        x:Math.round((W-drawWidth)/2),y:Math.round((H-drawHeight)/2),
        width:drawWidth,height:drawHeight,opacity:1,
      };
    };
    const insertionIndex=currentFrame;
    let insertedFrames: AnimationFrame[]=[];
    if(heldStill){
      const cel=makeCel(assets[0]);
      nextProject.rasterCels.push(cel);
      for(const frame of nextProject.frames){
        const layer=frame.layers.find(item=>item.id===layerId);
        if(!layer)throw new Error("Could not create the imported artwork layer.");
        layer.rasterCelId=cel.id;
      }
    }else{
      const sourceFrame=nextProject.frames[insertionIndex];
      insertedFrames=assets.map(asset=>{
        const cel=makeCel(asset);
        nextProject.rasterCels.push(cel);
        const frame=clone(sourceFrame);
        frame.duration=1;
        const layer=frame.layers.find(item=>item.id===layerId);
        if(!layer)throw new Error("Could not create the imported artwork layer.");
        layer.rasterCelId=cel.id;
        frame.rig=undefined;
        return frame;
      });
      nextProject.frames.splice(insertionIndex,0,...insertedFrames);
    }
    validateProject(nextProject);
    await saveRasterArtworkAssets(records);
    snapshot();
    project=nextProject;
    if(!heldStill)currentFrame=insertionIndex;
    selectedFrameIndices=heldStill?new Set([currentFrame]):new Set(insertedFrames.map((_,index)=>insertionIndex+index));
    lastSelectedFrame=currentFrame;
    selectedLayerId=layerId;
    setSelection([]);
    clearRasterArtworkImageCache();
    markDirty(true);
    renderAll();
    await hydrateRasterArtworkForProject(project);
    toast(heldStill
      ?"Imported one still artwork cel and held it across every frame"
      :"Imported "+assets.length+" numbered image frames as reusable raster cels");
  }
  async function importArtworkFileSequence(files: File[]){
    try{await importRasterArtworkSequence(files);}
    catch(error){toast("Artwork import failed: "+(error?.message||"unknown error"));}
  }
  async function importSpriteSheetFile(file: File,grid: string){
    if(!file)return;
    try{
      const mime=artworkMimeForFile(file);
      if(file.size>MAX_RASTER_ASSET_BYTES)throw new Error("The sprite sheet must be smaller than 16 MiB.");
      const bitmap=await createImageBitmap(file);
      try{
        if(bitmap.width>3840||bitmap.height>2160||bitmap.width*bitmap.height>8294400){
          throw new Error("Sprite sheet dimensions must be within 3840×2160 and 8.29 megapixels.");
        }
        const values=String(grid||"").split(/[,;x\s]+/).filter(Boolean).map(Number);
        if(values.length<2||values.length>3||!values.every(Number.isInteger))throw new Error("Enter rows, columns and optionally frame count, such as 4,4,12.");
        const [rows,columns,frameCount=rows*columns]=values;
        const cells=sliceSpriteSheet(bitmap.width,bitmap.height,rows,columns,frameCount);
        const files: File[]=[];
        for(const cell of cells){
          const canvas=document.createElement("canvas");
          canvas.width=cell.width;canvas.height=cell.height;
          const context=canvas.getContext("2d");
          if(!context)throw new Error("Could not prepare a sprite sheet cell.");
          context.drawImage(bitmap,cell.x,cell.y,cell.width,cell.height,0,0,cell.width,cell.height);
          const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("Could not encode a sprite sheet frame.")),"image/png"));
          if(blob.size>MAX_RASTER_ASSET_BYTES)throw new Error("A sliced sprite frame exceeds the 16 MiB image limit.");
          files.push(new File([blob],`sprite-frame-${String(cell.index+1).padStart(4,"0")}.png`,{type:"image/png"}));
          canvas.width=0;canvas.height=0;
        }
        await importRasterArtworkSequence(files);
      }finally{bitmap.close?.();}
    }catch(error){toast("Sprite sheet import failed: "+(error?.message||"unknown error"));}
  }
  $("importArtworkBtn").onclick=()=>$("importArtworkInput").click();
  $("importArtworkInput").onchange=async event=>{
    const input=event.target,files=Array.from(input.files||[]);
    await importArtworkFileSequence(files);
    input.value="";
  };
  $("importSpriteSheetBtn").onclick=()=>$("importSpriteSheetInput").click();
  $("importSpriteSheetInput").onchange=async event=>{
    const input=event.target,file=input.files?.[0];
    if(!file){input.value="";return;}
    const grid=await promptDialog("Sprite sheet grid","4,4,16","Slice & Import");
    if(grid)await importSpriteSheetFile(file,grid);
    input.value="";
  };
  $("projectName").oninput=()=>{project.name=$("projectName").value;markDirty();};
  $("saveProjectBtn").onclick=()=>{void saveProject();};$("openProjectBtn").onclick=()=>$("openProjectInput").click();
  $("openProjectInput").onchange=async e=>{const input=e.target,file=input.files?.[0];if(!file)return;try{if(!await confirmProjectReplacement("Discard edits & open file"))return;await openProjectFile(file);appNavigation?.showStudio();}catch(err){toast("Could not open project: "+(err?.message||"unknown error"));}finally{input.value="";}};
  $("newProjectBtn").onclick=async()=>{if(!await confirmProjectReplacement("Discard edits & continue"))return;modals.openNewProjectWizard();};
  async function exportWebM(){
    if(playing)stopPlayback();
    const btn=$("exportVideoBtn");
    const originalHtml=btn.innerHTML;
    btn.disabled=true;
    btn.textContent="Preparing WebM…";
    try{
      await preloadRasterArtworkForProject();
      const tracksToMix=project.audioTracks?.length
        ?project.audioTracks
        :(project.audio?[project.audio]:[]);
      const audioInputs=tracksToMix
        .filter(track=>track.assetId&&audioBuffers.has(track.assetId))
        .map((track,index)=>{
          const buffer=audioBuffers.get(track.assetId);
          return {
            id:String(track.id||("legacy-audio-"+index)),
            buffer,
            offsetFrames:Number.isFinite(track.offsetFrames)?track.offsetFrames:0,
            trimStartSec:Number.isFinite(track.trimStartSec)?track.trimStartSec:0,
            trimEndSec:Number.isFinite(track.trimEndSec)
              ?track.trimEndSec
              :(Number.isFinite(track.durationSec)?track.durationSec:buffer.duration),
            volume:Number.isFinite(track.volume)?track.volume:1,
            muted:Boolean(track.muted)
          };
        });
      const masterVolume=Math.max(0,Math.min(1,Number($("audioVolume")?.value??85)/100));
      const result=await exportProjectWebM({
        width:W,
        height:H,
        fps:project.fps,
        frames:project.frames,
        renderFrame:(frameIndex,context)=>{
          drawFrameInto(context,frameIndex,1,true,true,false,true);
        },
        audioInputs,
        masterVolume,
        audioMuted,
        onProgress:(label)=>{
          btn.textContent=label;
        }
      });
      downloadBlob(result.blob,fileSafeName(project.name)+".webm");
      toast(result.hasAudio
        ?`Movie exported with ${result.codecLabel} video and Opus audio`
        :`Video export finished (${result.codecLabel})`);
    }catch(err){
      if(err?.message==="WEBCODECS_UNAVAILABLE"){
        btn.disabled=false;
        btn.innerHTML=originalHtml;
        toast("Timestamped WebM encoding is unavailable; using the browser recorder fallback.");
        await exportWebMWithMediaRecorder();
        return;
      }
      toast("WebM export stopped: "+(err?.message||"encoding failed"));
    }finally{
      btn.disabled=false;
      btn.innerHTML=originalHtml;
    }
  }

  async function exportWebMWithMediaRecorder(){
    if(!window.MediaRecorder||!stage.captureStream){
      toast("WebM export is not supported in this browser");
      return;
    }
    if(playing)stopPlayback();

    const btn=$("exportVideoBtn");
    const origHtml=btn.innerHTML;
    const canvas=document.createElement("canvas");
    canvas.width=W;canvas.height=H;
    const ctx=canvas.getContext("2d");
    if(!ctx){
      toast("Could not prepare the video export canvas");
      return;
    }

    let canvasStream=null,mixedStream=null,recorder=null;
    let audioTimelineOscillator=null;
    const audioNodesToStop=[];
    const audioSourcesToSchedule=[];
    const totalFrames=project.frames.reduce((n,f)=>n+(f.duration||1),0);
    const totalExportSec=totalFrames/Math.max(1,project.fps||12);
    const tracksToMix=project.audioTracks?.length?project.audioTracks:(project.audio?[project.audio]:[]);
    const playableTracks=tracksToMix
      .filter(track=>track.assetId&&audioBuffers.has(track.assetId))
      .map((track,index)=>({...track,id:String(track.id||("legacy-audio-"+index))}));
    const audioTrackById=new Map(playableTracks.map(track=>[track.id,track]));
    const audioSchedule=audioMuted?[]:buildAudioPlaybackSchedule(playableTracks,project.fps,0,totalExportSec);
    const masterVol=Math.max(0,Math.min(1,Number($("audioVolume")?.value??85)/100));
    const hasAudioTracks=audioSchedule.length>0&&masterVol>0;
    try{
      await preloadRasterArtworkForProject();
      // Prefer zero-rate capture with explicit requestFrame() calls. This lets
      // each video frame use the same audio-clock-paced schedule below instead
      // of allowing the browser's fixed-rate capture throttle to drop a late
      // final frame. Fall back to timed capture if manual capture is unavailable.
      try{
        const manualStream=canvas.captureStream(0);
        const manualTrack=manualStream.getVideoTracks()[0];
        if(manualTrack&&typeof manualTrack.requestFrame==="function"){
          canvasStream=manualStream;
        }else{
          manualStream.getTracks().forEach(t=>t.stop());
        }
      }catch(_){}
      if(!canvasStream)canvasStream=canvas.captureStream(project.fps);
      const tracks=[...canvasStream.getVideoTracks()];
      if(hasAudioTracks){
        if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();
        if(audioCtx.state==="suspended")await audioCtx.resume();
        const dest=audioCtx.createMediaStreamDestination();
        // Keep the encoded audio track alive for the full project duration.
        // Without a silent source, MediaRecorder ends the audio stream as soon
        // as the last audible clip ends, even when the video continues.
        const timelineSilenceGain=audioCtx.createGain();
        timelineSilenceGain.gain.value=0;
        audioTimelineOscillator=audioCtx.createOscillator();
        audioTimelineOscillator.connect(timelineSilenceGain);
        timelineSilenceGain.connect(dest);
        audioNodesToStop.push(audioTimelineOscillator);
        for(const entry of audioSchedule){
          const audioTrack=audioTrackById.get(entry.trackId);
          const buf=audioTrack?.assetId?audioBuffers.get(audioTrack.assetId)||null:null;
          if(!buf)continue;
          const gain=audioCtx.createGain();
          gain.gain.value=entry.volume*masterVol;
          const src=audioCtx.createBufferSource();
          src.buffer=buf;
          src.connect(gain);
          gain.connect(dest);
          audioNodesToStop.push(src);
          audioSourcesToSchedule.push({source:src,entry});
        }
        if(audioNodesToStop.length){
          tracks.push(...dest.stream.getAudioTracks());
        }
      }
      mixedStream=new MediaStream(tracks);
      const candidates=tracks.length>1
        ? ["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"]
        : ["video/webm;codecs=vp9","video/webm"];
      const mime=candidates.find(c=>MediaRecorder.isTypeSupported(c))||"video/webm";
      recorder=new MediaRecorder(mixedStream,{mimeType:mime,videoBitsPerSecond:5000000});
    }catch(e){
      audioNodesToStop.forEach(s=>{try{s.stop();}catch(_){}});
      if(canvasStream)canvasStream.getTracks().forEach(t=>t.stop());
      if(mixedStream)mixedStream.getTracks().forEach(t=>t.stop());
      toast("Could not start video recording in this browser");
      return;
    }

    btn.disabled=true;
    btn.textContent="Rendering…";
    const resetButton=()=>{btn.disabled=false;btn.innerHTML=origHtml;};
    const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const track=canvasStream.getVideoTracks()[0];
    const requestFrame=()=>{
      if(track&&typeof track.requestFrame==="function")track.requestFrame();
    };

    const chunks=[];
    let failed=false;
    let resolveStopped;
    const stopped=new Promise(resolve=>{resolveStopped=resolve;});
    recorder.ondataavailable=e=>{
      if(e.data&&e.data.size)chunks.push(e.data);
    };
    recorder.onstop=()=>resolveStopped();
    recorder.onerror=()=>{failed=true;};

    try{
      recorder.start(200);
      // Start the audio clock only after MediaRecorder has entered its recording
      // state, preventing the first scheduled samples from being lost as pre-roll.
      const audioStartTime=audioCtx?.currentTime??0;
      if(audioTimelineOscillator){
        audioTimelineOscillator.start(audioStartTime);
        audioTimelineOscillator.stop(audioStartTime+totalExportSec);
      }
      for(const item of audioSourcesToSchedule){
        item.source.start(audioStartTime+item.entry.timelineStartSec,item.entry.bufferStartSec,item.entry.durationSec);
      }
      const exportStart=performance.now();
      const waitUntilPerformanceTime=async(targetPerformanceTime)=>{
        while(true){
          const remainingMs=targetPerformanceTime-performance.now();
          if(remainingMs<=0)return;
          await sleep(Math.max(1,Math.min(8,remainingMs)));
        }
      };
      const waitUntilTimelineSec=async(targetSec)=>{
        if(hasAudioTracks&&audioCtx){
          const targetAudioTime=audioStartTime+targetSec;
          // CanvasCaptureMediaStreamTrack timestamps are on the browser's
          // performance clock. Map each target AudioContext time to that same
          // clock using the browser-provided audio output timestamp pair, rather
          // than polling currentTime and capturing after the target has passed.
          // The mapping is refreshed for every frame, so device-clock drift does
          // not accumulate across a long recording.
          let timestamp=null;
          try{
            if(typeof audioCtx.getOutputTimestamp==="function"){
              const candidate=audioCtx.getOutputTimestamp();
              if(
                Number.isFinite(candidate?.contextTime)&&candidate.contextTime>0&&
                Number.isFinite(candidate?.performanceTime)&&candidate.performanceTime>0
              ){
                timestamp=candidate;
              }
            }
          }catch(_){}
          if(timestamp){
            const targetPerformanceTime=timestamp.performanceTime
              +(targetAudioTime-timestamp.contextTime)*1000;
            await waitUntilPerformanceTime(targetPerformanceTime);
          }else{
            // Older engines may not provide a usable output timestamp pair.
            while(audioCtx.currentTime<targetAudioTime){
              const remainingMs=(targetAudioTime-audioCtx.currentTime)*1000;
              await sleep(Math.max(1,Math.min(4,remainingMs)));
            }
          }
        }else{
          await sleep(Math.max(0,exportStart+targetSec*1000-performance.now()));
        }
      };

      // Opus final packets can end a little before the recorder's stop time.
      // Capture one final video frame near that audio-tail boundary so the two
      // encoded tracks finish together. AudioContext is the master clock when
      // audio is present; performance.now() is used for silent video exports.
      // Leave enough time for the explicitly requested final frame to reach
      // the recorder before the audio timeline ends. Its request is now paced
      // against a per-frame AudioContext-to-performance-clock mapping.
      // Silent exports retain a 10 ms lead.
      const finalFrameLeadSec=hasAudioTracks?0.025:0.01;
      const finalVideoFrameTime=Math.max(0,totalExportSec-finalFrameLeadSec);
      let step=0;

      for(let i=0;i<project.frames.length;i++){
        for(let hold=0;hold<(project.frames[i].duration||1);hold++){
          const frameTimeSec=step/Math.max(1,project.fps||12);
          if(frameTimeSec<finalVideoFrameTime){
            await waitUntilTimelineSec(frameTimeSec);
            drawFrameInto(ctx,i,1,true,true,false,true);
            requestFrame();
          }
          step++;
        }
      }

      await waitUntilTimelineSec(finalVideoFrameTime);
      drawFrameInto(ctx,project.frames.length-1,1,true,true,false,true);
      requestFrame();
      await waitUntilTimelineSec(totalExportSec);
      if(recorder.state!=="inactive")recorder.stop();
      await stopped;
    }catch(e){
      failed=true;
      try{
        if(recorder.state!=="inactive"){
          recorder.stop();
          await stopped;
        }
      }catch(_){}
    }finally{
      audioNodesToStop.forEach(s=>{try{s.stop();}catch(_){}});
      if(canvasStream)canvasStream.getTracks().forEach(t=>t.stop());
      if(mixedStream)mixedStream.getTracks().forEach(t=>t.stop());
      resetButton();
    }

    const blob=new Blob(chunks,{type:recorder.mimeType||"video/webm"});
    if(failed||!blob.size){
      toast("Video export did not produce a usable file. Try again in a current Chrome or Edge.");
      return;
    }
    downloadBlob(blob,fileSafeName(project.name)+".webm");
    toast(hasAudioTracks?"Movie exported with audio":"Video export finished");
  }
  async function exportMp4(){
    if(playing)stopPlayback();
    const btn=$("exportMp4Btn")||$("exportVideoBtn");
    const origHtml=btn.innerHTML;
    btn.disabled=true;
    btn.textContent="Encoding MP4…";
    try{
      await preloadRasterArtworkForProject();
      const audioInputs=[];
      const tracks=project.audioTracks?.length?project.audioTracks:(project.audio?[project.audio]:[]);
      const masterVol=Math.max(0,Math.min(1,Number($("audioVolume")?.value??85)/100));
      for(const t of tracks){
        if(t.muted||audioMuted)continue;
        const buf=t.assetId?audioBuffers.get(t.assetId)||null:null;
        if(buf&&buf.duration>0){
          audioInputs.push({
            buffer:buf,
            offsetFrames:Number.isFinite(t.offsetFrames)?t.offsetFrames:0,
            trimStartSec:Number.isFinite(t.trimStartSec)?t.trimStartSec:0,
            trimEndSec:Number.isFinite(t.trimEndSec)?t.trimEndSec:buf.duration,
            volume:Math.max(0,Math.min(1,Number.isFinite(t.volume)?t.volume:1))*masterVol
          });
        }
      }
      const result=await exportProjectMp4({
        width:W,
        height:H,
        fps:project.fps,
        frames:project.frames,
        renderFrame:(frameIndex,ctx)=>{
          drawFrameInto(ctx,frameIndex,1,true,true,false,true);
        },
        audioInputs,
        onProgress:(label)=>{
          btn.textContent=label;
        }
      });
      downloadBlob(result.blob,fileSafeName(project.name)+".mp4");
      toast(result.hasAudio
        ? `Exported ${result.codecLabel} MP4 with audio (${Math.round(result.blob.size/1024)} KB)`
        : `Exported ${result.codecLabel} MP4 without audio (${Math.round(result.blob.size/1024)} KB)`);
    }catch(err){
      if(err?.message==="WEBCODECS_UNAVAILABLE"||err?.name==="NotSupportedError"){
        toast("WebCodecs MP4 unavailable, falling back to WebM movie");
        exportWebM();
      }else{
        toast("MP4 export stopped: "+(err?.message||"encoding failed"));
      }
    }finally{
      btn.disabled=false;
      btn.innerHTML=origHtml;
    }
  }
  if($("exportMp4Btn"))$("exportMp4Btn").onclick=exportMp4;
  $("sampleProjectBtn").onclick=async()=>{
    if(!await confirmProjectReplacement("Discard edits & open sample"))return;
    dismissQuickstart();stopPlayback();stopPlaybackAudio();resetAudioRuntime();soloLayerId=null;loopStart=null;loopEnd=null;projectSessionGeneration++;clearLayerBitmapCache();clearReferenceImageCache();clearRasterArtworkImageCache();referenceAssetStore.clear();project=makeStarterAnimation();currentFrame=0;selectedFrameIndices=new Set([0]);lastSelectedFrame=0;selectedLayerId="layer-2";selectedReferenceId=null;setSelection([]);undoStack=[];redoStack=[];dirty=false;
    try{localStorage.removeItem(RECOVERY_KEY);localStorage.removeItem(RECOVERY_STATUS_KEY);}catch(_){}
    autosaveWarningShown=false;$("projectName").value=project.name;$("canvasBackground").value=project.canvas.background;$("fpsSelect").value=String(project.fps);$("saveStatus").textContent="Sample ready";$("saveStatus").classList.remove("unsaved");renderAll();toast("Editable sample ready · press Play");appNavigation?.showStudio();
  };
  const buildStoredZip=createStoredZip;

  async function exportPngSequence(){
    const btn=$("exportSequenceBtn");if(playing)stopPlayback();btn.disabled=true;
    const originalHtml=btn.innerHTML,entries=[];let totalBytes=0,canvas=null,ctx=null;
    try{
      canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;ctx=canvas.getContext("2d");
      if(!ctx)throw new Error("Could not create temporary export canvas.");
      for(let i=0;i<project.frames.length;i++){
        btn.textContent="PNG "+(i+1)+"/"+project.frames.length;
        await preloadRasterArtworkForFrame(i);
        drawFrameInto(ctx,i,1,true,true,false,true);
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("Could not encode frame "+(i+1))),"image/png"));
        totalBytes+=blob.size;if(totalBytes>192*1024*1024)throw new Error("PNG sequence is over the 192 MiB safety limit; export a shorter section.");
        entries.push({name:"frames/frame-"+String(i+1).padStart(4,"0")+".png",blob});
        if(i%4===3)await new Promise(resolve=>setTimeout(resolve,0));
      }
      const manifest={format:"animeforge-png-sequence",version:1,width:W,height:H,fps:project.fps,frames:project.frames.map((frame,index)=>({file:"frames/frame-"+String(index+1).padStart(4,"0")+".png",duration:frame.duration||1}))};
      entries.push({name:"animeforge-sequence.json",blob:new Blob([JSON.stringify(manifest,null,2)],{type:"application/json"})});
      const archive=await buildStoredZip(entries);downloadBlob(archive,fileSafeName(project.name)+"-png-sequence.zip");toast("Exported "+project.frames.length+" PNG frames with camera, FX & timing");
    }catch(err){toast("PNG sequence export stopped: "+err.message);}
    finally{
      entries.length=0;
      if(ctx)ctx.clearRect(0,0,W,H);if(canvas){canvas.width=0;canvas.height=0;}
      btn.disabled=false;btn.innerHTML=originalHtml;
    }
  }
  async function exportGif(){
    const btn=$("exportGifBtn");if(!btn)return;
    if(playing)stopPlayback();
    btn.disabled=true;
    const origHtml=btn.innerHTML;
    let srcCanvas=null,outCanvas=null,srcCtx=null,outCtx=null;
    try{
      const scale=Math.min(1,720/W);
      const gw=Math.max(32,Math.round(W*scale)),gh=Math.max(32,Math.round(H*scale));
      srcCanvas=document.createElement("canvas");srcCanvas.width=W;srcCanvas.height=H;srcCtx=srcCanvas.getContext("2d");
      outCanvas=document.createElement("canvas");outCanvas.width=gw;outCanvas.height=gh;outCtx=outCanvas.getContext("2d",{willReadFrequently:true});
      if(!srcCtx||!outCtx)throw new Error("Could not allocate GIF export buffers.");
      const gifFrames=[];
      for(let i=0;i<project.frames.length;i++){
        btn.textContent="GIF "+(i+1)+"/"+project.frames.length;
        await preloadRasterArtworkForFrame(i);
        drawFrameInto(srcCtx,i,1,true,true,false,true);
        outCtx.clearRect(0,0,gw,gh);
        outCtx.drawImage(srcCanvas,0,0,W,H,0,0,gw,gh);
        const img=outCtx.getImageData(0,0,gw,gh);
        const delayCs=Math.max(2,Math.round(((project.frames[i].duration||1)*100)/project.fps));
        gifFrames.push({width:gw,height:gh,rgba:img.data,delayCs});
        if(i%4===3)await new Promise(resolve=>setTimeout(resolve,0));
      }
      btn.textContent="Encoding GIF…";
      await new Promise(resolve=>setTimeout(resolve,0));
      const bytes=encodeAnimatedGif(gifFrames,0);
      downloadBlob(new Blob([bytes],{type:"image/gif"}),fileSafeName(project.name)+".gif");
      toast(`Exported ${gifFrames.length}-frame Animated GIF`);
    }catch(err){toast("GIF export stopped: "+err.message);}
    finally{
      if(srcCanvas){srcCanvas.width=0;srcCanvas.height=0;}
      if(outCanvas){outCanvas.width=0;outCanvas.height=0;}
      btn.disabled=false;btn.innerHTML=origHtml;
    }
  }
  $("exportSequenceBtn").onclick=exportPngSequence;
  if($("exportGifBtn"))$("exportGifBtn").onclick=exportGif;
  $("exportVideoBtn").onclick=exportWebM;
  $("exportFrameBtn").onclick=()=>{const canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;const ctx=canvas.getContext("2d");drawFrameInto(ctx,currentFrame,1,true,true,false,true);canvas.toBlob(blob=>{if(blob){downloadBlob(blob,`${fileSafeName(project.name)}-frame-${currentFrame+1}.png`);toast("Exported PNG");}else toast("PNG export failed");},"image/png");};
  async function exportSvgSequence(){
    const btn=$("exportSvgSeqBtn");if(!btn)return;
    if(playing)stopPlayback();
    btn.disabled=true;
    try{
      const entries=[];
      const rasterAssetPaths={};
      for(const metadata of project.rasterAssets||[]){
        const asset=await getRasterArtworkAsset(metadata.id);
        if(!asset||asset.size!==metadata.size||asset.sha256!==metadata.sha256||await sha256Blob(asset.blob)!==asset.sha256){
          throw new Error("Missing or damaged raster artwork media: "+metadata.name);
        }
        const extension=asset.mimeType==="image/webp"?"webp":"png";
        const path="assets/artwork/"+asset.id+"."+extension;
        rasterAssetPaths[asset.id]="../"+path;
        entries.push({name:path,blob:asset.blob});
      }
      project.frames.forEach((f,idx)=>{
        const svg=buildFrameSvg(f,W,H,project.canvas.background||"#ffffff",project.rasterCels||[],rasterAssetPaths);
        entries.push({name:`svg/frame-${String(idx+1).padStart(4,"0")}.svg`,blob:new Blob([svg],{type:"image/svg+xml"})});
      });
      entries.push({name:"animeforge-svg-sequence.json",blob:new Blob([JSON.stringify({format:"animeforge-svg-sequence",width:W,height:H,fps:project.fps,frameCount:project.frames.length},null,2)],{type:"application/json"})});
      const archive=await buildStoredZip(entries);
      downloadBlob(archive,fileSafeName(project.name)+"-svg-sequence.zip");
      toast(`Exported ${project.frames.length} vector SVG frames`);
    }catch(err){toast("SVG export failed: "+err.message);}
    finally{btn.disabled=false;}
  }
  async function exportSpriteSheet(){
    const btn=$("exportSpriteBtn");if(!btn)return;
    if(playing)stopPlayback();
    btn.disabled=true;
    try{
      const n=project.frames.length,cols=Math.max(1,Math.ceil(Math.sqrt(n))),rows=Math.ceil(n/cols);
      const sheetW=cols*W,sheetH=rows*H;
      if(sheetW>8192||sheetH>8192)throw new Error("Sprite sheet exceeds 8192px texture limit; reduce resolution or frames.");
      const canvas=document.createElement("canvas");canvas.width=sheetW;canvas.height=sheetH;
      const ctx=canvas.getContext("2d");
      const atlasFrames=[];
      for(let i=0;i<n;i++){
        const col=i%cols,row=Math.floor(i/cols),ox=col*W,oy=row*H;
        await preloadRasterArtworkForFrame(i);
        ctx.save();ctx.beginPath();ctx.rect(ox,oy,W,H);ctx.clip();ctx.translate(ox,oy);
        drawFrameInto(ctx,i,1,true,true,false,true);
        ctx.restore();
        atlasFrames.push({frame:i+1,x:ox,y:oy,w:W,h:H,duration:project.frames[i].duration||1});
      }
      const pngBlob=await new Promise((resolve,reject)=>canvas.toBlob(v=>v?resolve(v):reject(new Error("Sprite sheet encode failed")),"image/png"));
      const atlas={format:"animeforge-spritesheet",width:sheetW,height:sheetH,frameWidth:W,frameHeight:H,fps:project.fps,columns:cols,rows,frames:atlasFrames};
      const zip=await buildStoredZip([
        {name:fileSafeName(project.name)+"-spritesheet.png",blob:pngBlob},
        {name:fileSafeName(project.name)+"-atlas.json",blob:new Blob([JSON.stringify(atlas,null,2)],{type:"application/json"})},
      ]);
      downloadBlob(zip,fileSafeName(project.name)+"-spritesheet.zip");
      toast(`Exported ${cols}×${rows} sprite sheet + JSON atlas`);
    }catch(err){toast("Sprite sheet export stopped: "+err.message);}
    finally{btn.disabled=false;}
  }
  async function exportContactSheets(){
    const btn=$("exportContactSheetBtn");
    if(!btn)return;
    if(playing)stopPlayback();
    btn.disabled=true;
    const originalText=btn.textContent;
    btn.textContent="Preparing sheets…";
    try{
      await hydrateRasterArtworkForProject(project);
      const entries=[];
      const pageSize=60;
      const pageCount=Math.ceil(project.frames.length/pageSize);
      for(let page=0;page<pageCount;page++){
        const first=page*pageSize;
        const frameIndices=Array.from({length:Math.min(pageSize,project.frames.length-first)},(_,offset)=>first+offset);
        const layout=createContactSheetLayout(frameIndices.length,240,135,4,16,28);
        if(layout.width>8192||layout.height>8192||layout.width*layout.height>32000000){
          throw new Error("Contact sheet page exceeds the safe image size.");
        }
        const canvas=document.createElement("canvas");
        canvas.width=layout.width;canvas.height=layout.height;
        const context=canvas.getContext("2d");
        if(!context)throw new Error("Could not create a contact sheet canvas.");
        context.fillStyle="#111827";context.fillRect(0,0,canvas.width,canvas.height);
        for(let offset=0;offset<frameIndices.length;offset++){
          const frameIndex=frameIndices[offset];
          const column=offset%layout.columns;
          const row=Math.floor(offset/layout.columns);
          const x=layout.gap+column*(layout.cellWidth+layout.gap);
          const y=layout.gap+row*(layout.cellHeight+layout.headerHeight+layout.gap);
          const frame=project.frames[frameIndex];
          await preloadRasterArtworkForFrame(frameIndex);
          context.fillStyle="#202b3a";
          context.fillRect(x,y,layout.cellWidth,layout.headerHeight);
          context.fillStyle="#f4f7fb";
          context.font="600 12px sans-serif";
          context.textBaseline="middle";
          context.fillText("Frame "+(frameIndex+1)+" · "+(frame.duration||1)+"f",x+8,y+layout.headerHeight/2);
          context.save();
          context.translate(x,y+layout.headerHeight);
          context.scale(layout.cellWidth/W,layout.cellHeight/H);
          drawFrameInto(context,frameIndex,1,true,true,false,true);
          context.restore();
        }
        const pngBlob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("Could not encode the contact sheet.")),"image/png"));
        entries.push({name:"contact-sheets/page-"+String(page+1).padStart(3,"0")+".png",blob:pngBlob});
        canvas.width=0;canvas.height=0;
        btn.textContent="Prepared "+(page+1)+" / "+pageCount;
      }
      entries.push({name:"contact-sheets/manifest.json",blob:new Blob([JSON.stringify({
        format:"animeforge-contact-sheets",
        project:project.name,
        fps:project.fps,
        frameCount:project.frames.length,
        framesPerPage:pageSize,
        pages:pageCount,
      },null,2)],{type:"application/json"})});
      const archive=await buildStoredZip(entries);
      downloadBlob(archive,fileSafeName(project.name)+"-contact-sheets.zip");
      toast("Exported "+project.frames.length+" frames across "+pageCount+" visual inspection sheet"+(pageCount===1?"":"s"));
    }catch(error){
      toast("Contact sheet export failed: "+(error?.message||"unknown error"));
    }finally{
      btn.disabled=false;
      btn.textContent=originalText;
    }
  }
  if($("exportSvgSeqBtn"))$("exportSvgSeqBtn").onclick=exportSvgSequence;
  if($("exportSpriteBtn"))$("exportSpriteBtn").onclick=exportSpriteSheet;
  if($("exportContactSheetBtn"))$("exportContactSheetBtn").onclick=exportContactSheets;

  function connectCollab(roomId, artistName){
    disconnectCollab(true);
    collabRoomId=roomId||"studio-cut-01";
    collabArtistName=artistName||"Artist";
    const proto=location.protocol==="https:"?"wss:":"ws:";
    const wsUrl=`${proto}//${location.host}/ws?room=${encodeURIComponent(collabRoomId)}&name=${encodeURIComponent(collabArtistName)}`;
    try{
      collabSocket=new WebSocket(wsUrl);
      collabSocket.onmessage=evt=>{
        try{
          const msg=JSON.parse(evt.data);
          if(msg.type==="room:init"){
            collabClientId=msg.clientId;
            collabPeers=msg.peers||[];
            if($("collabDot"))$("collabDot").classList.add("online");
            if(msg.projectSnapshot){
              isRemoteUpdate=true;
              try{loadNormalizedProject(msg.projectSnapshot);}finally{isRemoteUpdate=false;}
            }else if(collabSocket.readyState===WebSocket.OPEN){
              collabSocket.send(JSON.stringify({type:"project:sync",opId:makeId("op"),projectSnapshot:project}));
            }
            modals.refreshCollabModal();
            toast(`Connected to room "${msg.roomId}"`);
          }else if(msg.type==="presence:update"){
            collabPeers=msg.peers||[];
            modals.refreshCollabModal();
            renderStage();
          }else if(msg.type==="cursor:move"){
            const peer=collabPeers.find(p=>p.clientId===msg.clientId);
            if(peer)peer.cursor=msg.cursor;
            else collabPeers.push({clientId:msg.clientId,name:msg.name,color:msg.color,cursor:msg.cursor});
            renderStage();
          }else if(msg.type==="project:sync"&&msg.op?.payload){
            isRemoteUpdate=true;
            try{loadNormalizedProject(msg.op.payload);}finally{isRemoteUpdate=false;}
            toast("Synced update from collaborator");
          }
        }catch(_){}
      };
      collabSocket.onclose=()=>{
        collabSocket=null;collabPeers=[];
        if($("collabDot"))$("collabDot").classList.remove("online");
        modals.refreshCollabModal();
      };
    }catch(err){toast("WebSocket connection failed: "+err.message);}
  }
  function disconnectCollab(silent=false){
    if(collabSocket){try{collabSocket.close();}catch(_){}collabSocket=null;}
    collabPeers=[];collabClientId=null;
    if($("collabDot"))$("collabDot").classList.remove("online");
    if(!silent){modals.refreshCollabModal();toast("Disconnected from room");}
  }

  const studioApi = {
    getProject: () => project,
    getCurrentFrameIndex: () => currentFrame,
    selectFrame: (idx) => selectFrame(idx),
    addFrame: (dup=false) => addFrame(dup),
    addStroke: (strokeData) => {
      const layer = layerNow();
      if (!layer || layer.locked) return false;
      layer.strokes.push({
        tool: strokeData.tool || "pencil",
        color: strokeData.color || "#202832",
        size: Number(strokeData.size) || 5,
        opacity: strokeData.opacity !== undefined ? Math.max(0.05, Math.min(1, Number(strokeData.opacity) || 1)) : 1,
        brushStyle: strokeData.brushStyle || "pencil",
        stabilizer: 0,
        filled: Boolean(strokeData.filled),
        fillColor: strokeData.fillColor || strokeData.color || "#63d7bd",
        fillType: strokeData.fillType || "solid",
        points: Array.isArray(strokeData.points) ? strokeData.points : [],
      });
      invalidateLayerBitmap(layer);
      return true;
    },
    setCamera: (camObj) => {
      const f = project.frames[currentFrame];
      f.camera = { keyframe: true, x: camObj.x||0, y: camObj.y||0, zoom: camObj.zoom||1, rotationDeg: camObj.rotationDeg||0, easing: camObj.easing||"ease-in-out" };
    },
    getRig: () => project.frames[currentFrame]?.rig || null,
    setRig: (rigPose) => {
      project.frames[currentFrame].rig = { ...(project.frames[currentFrame].rig || createDefaultRigPose(W/2, Math.round(H*0.58))), ...rigPose, enabled: true };
    },
    tweenToNext: () => tweenToNextFrame(),
    render: () => { markDirty(true); renderAll(); },
  };
  window.animeforge = studioApi;

  const modals = createStudioModals({
    getProject: () => project,
    applyDirectorPlan: (plan, mode = "replace") => {
      if (!plan?.frames?.length) return;
      dismissQuickstart();
      snapshot();
      if (mode === "replace" && Number.isInteger(plan.recommendedFps) && plan.recommendedFps >= 6 && plan.recommendedFps <= 24) {
        project.fps = plan.recommendedFps;
        $("fpsSelect").value = String(project.fps);
      }
      const clampX = (x) => Math.max(0, Math.min(W, Number(x) || 0));
      const clampY = (y) => Math.max(0, Math.min(H, Number(y) || 0));
      if (mode === "append" && project.frames[0]?.layers?.length === 1) {
        const charId = project.frames[0].layers[0].id === "layer-2" ? "layer-char" : "layer-2";
        for (const f of project.frames) f.layers.push(emptyLayer("Character", charId));
      }
      const templateLayers = mode === "append" ? project.frames[0].layers : [emptyLayer("Background", "layer-1"), emptyLayer("Character", "layer-2")];
      const nextFrames = plan.frames.map((pf) => {
        const frameLayers = templateLayers.map((tl, idx) => emptyLayer(idx === 0 ? "Background" : (tl.name || "Character"), tl.id));
        const bgTarget = frameLayers[0];
        const charTarget = frameLayers[1] || frameLayers[0];
        for (const st of pf.strokes || []) {
          const pts = (st.points || []).map((p) => ({ x: clampX(p.x), y: clampY(p.y), pressure: 0.5 }));
          if (!pts.length) continue;
          const cleanStroke = {
            tool: ["pencil", "line", "rectangle", "ellipse"].includes(st.tool) ? st.tool : "pencil",
            color: /^#[0-9a-f]{6}$/i.test(st.color || "") ? st.color : "#202832",
            size: Math.max(1, Math.min(48, Number(st.size) || 5)),
            opacity: 1,
            brushStyle: "ink",
            stabilizer: 0.2,
            filled: Boolean(st.filled),
            fillColor: /^#[0-9a-f]{6}$/i.test(st.fillColor || "") ? st.fillColor : "#63d7bd",
            fillType: "solid",
            points: pts,
          };
          if ((st.layerRole || "").toLowerCase().includes("background")) bgTarget.strokes.push(cleanStroke);
          else charTarget.strokes.push(cleanStroke);
        }
        const frameObj = { duration: Math.max(1, Math.min(24, Math.round(pf.duration || 1))), viseme: "rest", layers: frameLayers };
        if (pf.camera) {
          frameObj.camera = {
            keyframe: true,
            x: Math.max(-480, Math.min(480, Number(pf.camera.x) || 0)),
            y: Math.max(-270, Math.min(270, Number(pf.camera.y) || 0)),
            zoom: Math.max(0.5, Math.min(2.5, Number(pf.camera.zoom) || 1)),
            rotationDeg: Math.max(-45, Math.min(45, Number(pf.camera.rotationDeg) || 0)),
            easing: "ease-in-out",
          };
        }
        if (pf.rigPose && pf.rigPose.enabled !== false) {
          const baseRig = createDefaultRigPose(W / 2, Math.round(H * 0.58));
          frameObj.rig = {
            ...baseRig,
            enabled: true,
            hipX: clampX(pf.rigPose.hipX ?? baseRig.hipX),
            hipY: clampY(pf.rigPose.hipY ?? baseRig.hipY),
            leanDeg: Math.max(-45, Math.min(45, Number(pf.rigPose.leanDeg) || 0)),
            lHandX: clampX(pf.rigPose.lHandX ?? baseRig.lHandX),
            lHandY: clampY(pf.rigPose.lHandY ?? baseRig.lHandY),
            rHandX: clampX(pf.rigPose.rHandX ?? baseRig.rHandX),
            rHandY: clampY(pf.rigPose.rHandY ?? baseRig.rHandY),
            lFootX: clampX(pf.rigPose.lFootX ?? baseRig.lFootX),
            lFootY: clampY(pf.rigPose.lFootY ?? baseRig.lFootY),
            rFootX: clampX(pf.rigPose.rFootX ?? baseRig.rFootX),
            rFootY: clampY(pf.rigPose.rFootY ?? baseRig.rFootY),
          };
        }
        return frameObj;
      });
      if (mode === "append") {
        const insertAt = Math.min(project.frames.length, currentFrame + 1);
        project.frames.splice(insertAt, 0, ...nextFrames);
        currentFrame = insertAt;
        selectedFrameIndices = new Set([currentFrame]);
        lastSelectedFrame = currentFrame;
        selectedLayerId = project.frames[currentFrame].layers[1]?.id || project.frames[currentFrame].layers[0].id;
      } else {
        soloLayerId = null;
        loopStart = null;
        loopEnd = null;
        project.frames = nextFrames;
        currentFrame = 0;
        selectedFrameIndices = new Set([0]);
        lastSelectedFrame = 0;
        selectedLayerId = "layer-2";
      }
      clearLayerBitmapCache();
      markDirty(true);
      renderAll();
      toast(`AI Director ${mode === "append" ? "appended" : "staged"} ${nextFrames.length} editable frames`);
      appNavigation?.showStudio();
    },
    confirmReplaceProject: (action) => confirmProjectReplacement(action || "Discard edits & open project"),
    loadProjectFromData: (data) => {
      try {
        dismissQuickstart();
        loadNormalizedProject(data);
        toast(`Opened "${project.name}" from Library`);
        appNavigation?.showStudio();
      } catch (err) {
        toast("Could not load library project: " + err.message);
      }
    },
    runStudioScript: (code) => {
      dismissQuickstart();
      snapshot();
      const fn = new Function("animeforge", code);
      const out = fn(studioApi);
      clearLayerBitmapCache();
      markDirty(true);
      renderAll();
      return out === undefined ? "Script executed" : String(out);
    },
    getCollabState: () => ({
      connected: Boolean(collabSocket && collabSocket.readyState === WebSocket.OPEN),
      roomId: collabRoomId,
      artistName: collabArtistName,
      peers: collabPeers,
    }),
    connectCollab,
    disconnectCollab: () => disconnectCollab(false),
    createProjectWithSettings: (settings) => {
      dismissQuickstart();
      stopPlayback();
      stopPlaybackAudio();
      resetAudioRuntime();
      soloLayerId = null;
      loopStart = null;
      loopEnd = null;
      setViewAngle(0);
      clearLayerBitmapCache();
      clearReferenceImageCache();
      referenceAssetStore.clear();
      if (settings.width !== W || settings.height !== H) setStageResolution(settings.width, settings.height);
      projectSessionGeneration++;
      project = newProject(settings.name || "Untitled animation");
      project.fps = Math.max(6, Math.min(30, Number(settings.fps) || 12));
      project.canvas.background = /^#[0-9a-f]{6}$/i.test(settings.background || "") ? settings.background : "#ffffff";
      currentFrame = 0;
      selectedFrameIndices = new Set([0]);
      lastSelectedFrame = 0;
      selectedLayerId = "layer-1";
      selectedReferenceId = null;
      setSelection([]);
      undoStack = [];
      redoStack = [];
      dirty = false;
      try { localStorage.removeItem(RECOVERY_KEY); localStorage.removeItem(RECOVERY_STATUS_KEY); } catch (_) {}
      autosaveWarningShown = false;
      $("projectName").value = project.name;
      $("canvasBackground").value = project.canvas.background;
      $("fpsSelect").value = String(project.fps);
      $("saveStatus").textContent = "Saved locally";
      $("saveStatus").classList.remove("unsaved");
      renderAll();
      toast(`New ${settings.width}×${settings.height} scene ready`);
      appNavigation?.showStudio();
    },
    getPreferences: () => ({
      theme: document.body.classList.contains("theme-light") ? "light" : "dark",
      pureWhite: document.body.classList.contains("pure-white-canvas"),
      inspectorStacked: document.body.classList.contains("inspector-stacked"),
      onion,
      cameraPreview: cameraPreviewEnabled,
      loopPlayback,
      stylusPressure: Boolean($("pressureToggle")?.checked),
      velocityTaper: Boolean($("velocityTaperToggle")?.checked),
      fps: project.fps,
      resolution: `${W}x${H}`,
      workspace: activeWorkspace,
    }),
    updatePreference: (key, value) => {
      if (key === "theme") {
        applyTheme(value === "light" ? "light" : "dark");
      } else if (key === "workspace") {
        applyWorkspacePreset(String(value || "animation"), true, false);
      } else if (key === "pureWhite") {
        const pure = Boolean(value);
        document.body.classList.toggle("pure-white-canvas", pure);
        if ($("pureWhiteBtn")) $("pureWhiteBtn").classList.toggle("toggle-on", pure);
      } else if (key === "inspectorStacked") {
        const stacked = Boolean(value);
        document.body.classList.toggle("inspector-stacked", stacked);
        if ($("toggleInspectorStackBtn")) $("toggleInspectorStackBtn").classList.toggle("toggle-on", stacked);
      } else if (key === "onion") {
        onion = Boolean(value);
        if ($("onionBtn")) {
          $("onionBtn").innerHTML = ICO_ONION + (onion ? "Onion: on" : "Onion: off");
          $("onionBtn").classList.toggle("toggle-on", onion);
        }
        renderStage();
      } else if (key === "cameraPreview") {
        cameraPreviewEnabled = Boolean(value);
        if ($("cameraPreviewBtn")) {
          $("cameraPreviewBtn").classList.toggle("toggle-on", cameraPreviewEnabled);
          $("cameraPreviewBtn").textContent = cameraPreviewEnabled ? "Cam: on" : "Cam: off";
        }
        renderStage();
      } else if (key === "loopPlayback") {
        loopPlayback = Boolean(value);
        if ($("loopBtn")) {
          $("loopBtn").classList.toggle("toggle-on", loopPlayback);
          $("loopBtn").textContent = loopPlayback ? "Loop" : "Once";
        }
      } else if (key === "stylusPressure") {
        if ($("pressureToggle")) $("pressureToggle").checked = Boolean(value);
      } else if (key === "velocityTaper") {
        if ($("velocityTaperToggle")) $("velocityTaperToggle").checked = Boolean(value);
      } else if (key === "fps") {
        const nextFps = Math.max(6, Math.min(30, Number(value) || 12));
        snapshot();
        project.fps = nextFps;
        if ($("fpsSelect")) $("fpsSelect").value = String(nextFps);
        markDirty();
        renderMeta();
        renderFramesStrip();
      } else if (key === "resolution" && typeof value === "string") {
        const [rw, rh] = value.split("x").map(Number);
        if (rw && rh) {
          snapshot();
          project.canvas.width = rw;
          project.canvas.height = rh;
          setStageResolution(rw, rh);
          if ($("resolutionSelect")) $("resolutionSelect").value = `${rw}x${rh}`;
          markDirty(true);
          renderAll();
        }
      }
    },
    getCommands: () => [
      { id: "tool-pencil", category: "Tool", title: "Brush Tool", shortcut: "B", keywords: "draw pencil ink", run: () => setTool("pencil") },
      { id: "tool-eraser", category: "Tool", title: "Eraser Tool", shortcut: "E", keywords: "erase clear", run: () => setTool("eraser") },
      { id: "tool-bucket", category: "Tool", title: "Paint Bucket Fill", shortcut: "G", keywords: "fill color", run: () => setTool("bucket") },
      { id: "tool-select", category: "Tool", title: "Select & Transform", shortcut: "V", keywords: "move resize", run: () => setTool("select") },
      { id: "tool-lasso", category: "Tool", title: "Lasso Select", shortcut: "L", keywords: "selection freehand", run: () => setTool("lasso") },
      { id: "tool-wand", category: "Tool", title: "Magic Wand Select", shortcut: "W", keywords: "region lift", run: () => setTool("wand") },
      { id: "tool-eyedropper", category: "Tool", title: "Eyedropper Color Picker", shortcut: "I", keywords: "sample colour", run: () => setTool("eyedropper") },
      { id: "tool-pan", category: "Tool", title: "Pan Stage", shortcut: "H", keywords: "hand drag", run: () => setTool("pan") },
      { id: "tool-reference", category: "Tool", title: "Reference Image Tool", shortcut: "R", keywords: "guide photo", run: () => setTool("reference") },
      { id: "tool-rig", category: "Tool", title: "2D IK Rigging Tool", shortcut: "K", keywords: "skeleton bones pose", run: () => setTool("rig") },
      { id: "tool-text", category: "Tool", title: "Text Tool", shortcut: "T", keywords: "type title", run: () => setTool("text") },
      { id: "frame-add", category: "Timeline", title: "Add Blank Frame", keywords: "new frame cel", run: () => addFrame(false) },
      { id: "frame-dup", category: "Timeline", title: "Duplicate Current Frame", keywords: "copy frame", run: () => addFrame(true) },
      { id: "frame-del", category: "Timeline", title: "Delete Current Frame", keywords: "remove frame", run: () => deleteFrame() },
      { id: "layer-add", category: "Layers", title: "Add New Layer", keywords: "layer stack", run: () => addLayer() },
      { id: "play-toggle", category: "Playback", title: playing ? "Pause Animation" : "Play Animation", shortcut: "Space", keywords: "preview", run: () => (playing ? stopPlayback() : startPlayback()) },
      { id: "onion-toggle", category: "Stage", title: onion ? "Disable Onion Skin" : "Enable Onion Skin", shortcut: "O", keywords: "ghost trace frames", run: () => $("onionBtn")?.click() },
      { id: "cam-preview", category: "Stage", title: cameraPreviewEnabled ? "Disable 2.5D Camera Preview" : "Enable 2.5D Camera Preview", keywords: "multiplane zoom pan", run: () => $("cameraPreviewBtn")?.click() },
      { id: "flip-view", category: "Stage", title: "Flip Canvas View Horizontally", shortcut: "F", keywords: "mirror view", run: () => toggleViewFlip() },
      { id: "grid-cycle", category: "Stage", title: "Cycle Guide Grid", keywords: "thirds 48px safe frame", run: () => $("gridBtn")?.click() },
      { id: "xsheet-toggle", category: "Timeline", title: xsheetOpen ? "Switch to Frame Strip" : "Open Multi-Track X-Sheet", keywords: "dope sheet exposure", run: () => $("toggleXSheetBtn")?.click() },
      { id: "audio-strip", category: "Audio", title: audioStripOpen ? "Hide Audio Track Strip" : "Open Audio Track Strip", keywords: "mic waveform lip sync", run: () => toggleAudioStrip() },
      { id: "pure-white", category: "View", title: "Toggle Pure White Canvas", keywords: "clean white paper", run: () => $("pureWhiteBtn")?.click() },
      { id: "focus-mode", category: "View", title: "Toggle Distraction-Free Focus Mode", shortcut: "Tab", keywords: "fullscreen canvas", run: () => toggleFocusMode() },
      { id: "topbar-toggle", category: "View", title: "Toggle Top Header Bar", shortcut: "Ctrl+Shift+M", keywords: "topbar minimize header", run: () => toggleTopbar() },
      { id: "timeline-collapse", category: "View", title: "Toggle Timeline Collapse", shortcut: "Ctrl+Shift+T", keywords: "timeline minimize bottom", run: () => toggleTimelineCollapse() },
      { id: "inspector-toggle", category: "View", title: "Toggle Inspector Panel", shortcut: "\\", keywords: "panel drawer", run: () => toggleInspector() },
      { id: "screening-open", category: "Playback", title: "Launch Full-Screen Screening Player", keywords: "theater review", run: () => openScreeningPlayer() },
      { id: "zoom-fit", category: "View", title: "Fit Canvas to Viewport", keywords: "reset zoom", run: () => fitStageZoom() },
      ...WORKSPACE_PRESETS.map((wp) => ({
        id: `ws-${wp.id}`,
        category: "Workspace",
        title: `Workspace: ${wp.label}`,
        keywords: `layout arrange ${wp.description}`,
        run: () => applyWorkspacePreset(wp.id, true, false),
      })),
      { id: "ws-reset", category: "Workspace", title: "Restore Default Workspace", keywords: "reset layout", run: () => applyWorkspacePreset("default", true, false) },
      { id: "proj-new", category: "Project", title: "New Project Wizard…", keywords: "aspect ratio blank", run: () => $("newProjectBtn")?.click() },
      { id: "proj-sample", category: "Project", title: "Open Bouncing Ball Sample", keywords: "demo sample", run: () => $("sampleProjectBtn")?.click() },
      { id: "proj-lib", category: "Project", title: "Open Project Library", keywords: "saved indexeddb", run: () => modals.openLibrary() },
      { id: "proj-save", category: "Project", title: "Save Project (.animeforge)", keywords: "download backup", run: () => $("saveProjectBtn")?.click() },
      { id: "ai-director", category: "AI", title: "Open AI Director Storyboard…", keywords: "storyboard gemini generate", run: () => modals.openAiDirector() },
      { id: "settings-hub", category: "Settings", title: "Open Unified Settings Hub…", keywords: "preferences theme fps", run: () => modals.openSettingsHub() },
      { id: "shortcuts-guide", category: "Help", title: "Keyboard Shortcuts & Gestures", shortcut: "?", keywords: "hotkeys touch", run: () => modals.openShortcuts() },
      { id: "theme-toggle", category: "Theme", title: "Toggle Dark / Light Theme", keywords: "appearance", run: () => $("themeToggleBtn")?.click() },
      { id: "export-png", category: "Export", title: "Export Current Frame (PNG)", keywords: "image", run: () => $("exportFrameBtn")?.click() },
      { id: "export-gif", category: "Export", title: "Export Animated GIF", keywords: "loop", run: () => $("exportGifBtn")?.click() },
      { id: "export-mp4", category: "Export", title: "Export MP4 Video + Audio", keywords: "video h264", run: () => $("exportMp4Btn")?.click() },
      { id: "export-webm", category: "Export", title: "Export WebM Video + Audio", keywords: "video opus", run: () => $("exportVideoBtn")?.click() },
      { id: "go-home", category: "Navigation", title: "Return to AnimeForge Home", keywords: "projects start screen", run: () => appNavigation?.showHome() },
    ],
    openScreeningPlayer: () => openScreeningPlayer(),
    toast,
  });

  if($("commandPaletteMenuBtn"))$("commandPaletteMenuBtn").onclick=()=>modals.openCommandPalette();
  if($("aiDirectorBtn"))$("aiDirectorBtn").onclick=()=>modals.openAiDirector();
  if($("libraryBtn"))$("libraryBtn").onclick=()=>modals.openLibrary();
  if($("collabBtn"))$("collabBtn").onclick=()=>modals.openCollab();
  if($("scriptBtn"))$("scriptBtn").onclick=()=>modals.openScriptConsole();
  if($("settingsHubMenuBtn"))$("settingsHubMenuBtn").onclick=()=>modals.openSettingsHub();
  if($("screeningMenuBtn"))$("screeningMenuBtn").onclick=()=> $("screeningBtn")?.click();
  if($("settingsMenuBtn"))$("settingsMenuBtn").onclick=()=> $("settingsHubMenuBtn")?.click();

  appNavigation = createStudioNavigation({
    getProject: () => project,
    setWorkspacePreset: (preset) => applyWorkspacePreset(preset, true, true),
    openNewProjectWizard: () => $("newProjectBtn").click(),
    openSampleProject: () => $("sampleProjectBtn").click(),
    openProjectFile: () => $("openProjectInput").click(),
    openProjectLibrary: () => { void modals.openLibrary(); },
    openAiDirector: (initialPrompt) => modals.openAiDirector(initialPrompt),
    confirmReplaceProject: () => confirmProjectReplacement("Discard edits & open project"),
    loadProjectFromData: (data) => {
      loadNormalizedProject(data);
      toast(`Opened "${project.name}" from your Project Library`);
    },
    onLeaveStudio: () => {
      if (playing) stopPlayback();
      stopPlaybackAudio();
    },
    toast,
  });

  if (new URLSearchParams(location.search).get("autostart") === "1") {
    appNavigation.showStudio();
  } else {
    appNavigation.showHome();
  }

  let screeningPlaying=false, screeningLoop=true, screeningTimer=0, screeningFrame=0, screeningSpeed=1;
  function openScreeningPlayer(){
    const overlay=$("screeningPlayerOverlay");if(!overlay)return;
    overlay.classList.add("open");
    screeningFrame=currentFrame;
    screeningPlaying=true;
    if($("screenPlayBtn"))$("screenPlayBtn").textContent="⏸ Pause";
    if($("screeningStageWrap"))$("screeningStageWrap").style.aspectRatio=`${W}/${H}`;
    startScreeningLoop();
  }
  function closeScreeningPlayer(){
    screeningPlaying=false;
    clearTimeout(screeningTimer);
    const overlay=$("screeningPlayerOverlay");if(!overlay)return;
    overlay.classList.remove("open");
  }
  function startScreeningLoop(){
    if(!screeningPlaying)return;
    const cvs=$("screeningCanvas");if(!cvs){screeningPlaying=false;return;}
    const ctx=cvs.getContext("2d");
    if(cvs.width!==W||cvs.height!==H){cvs.width=W;cvs.height=H;}
    drawFrameInto(ctx,screeningFrame,1,true,true,true,true);
    const totalFrames=project.frames.reduce((n,f)=>n+(f.duration||1),0);
    const timeSec=(screeningFrame/project.fps).toFixed(2), totalSec=(totalFrames/project.fps).toFixed(2);
    if($("screenTimeInfo"))$("screenTimeInfo").textContent=`Frame ${screeningFrame+1}/${project.frames.length} (${timeSec}s / ${totalSec}s)`;
    const delay=Math.round((1000/project.fps)/screeningSpeed);
    screeningTimer=setTimeout(()=>{
      if(!screeningPlaying)return;
      if(!screeningLoop&&screeningFrame>=project.frames.length-1){
        screeningPlaying=false;
        if($("screenPlayBtn"))$("screenPlayBtn").textContent="▶ Play";
        return;
      }
      screeningFrame=(screeningFrame+1)%project.frames.length;
      startScreeningLoop();
    },delay);
  }
  if($("screeningBtn"))$("screeningBtn").onclick=openScreeningPlayer;
  if($("screenCloseBtn"))$("screenCloseBtn").onclick=closeScreeningPlayer;
  if($("screenLoopBtn"))$("screenLoopBtn").onclick=()=>{
    screeningLoop=!screeningLoop;
    $("screenLoopBtn").classList.toggle("toggle-on",screeningLoop);
    $("screenLoopBtn").textContent=screeningLoop?"Loop: On":"Loop: Off";
  };
  if($("screenPlayBtn"))$("screenPlayBtn").onclick=()=>{
    screeningPlaying=!screeningPlaying;
    $("screenPlayBtn").textContent=screeningPlaying?"⏸ Pause":"▶ Play";
    if(screeningPlaying)startScreeningLoop();
    else clearTimeout(screeningTimer);
  };
  if($("screenSpeedSelect"))$("screenSpeedSelect").onchange=()=>{screeningSpeed=Number($("screenSpeedSelect").value)||1;};
  if($("pureWhiteBtn"))$("pureWhiteBtn").onclick=()=>{
    const pure=document.body.classList.toggle("pure-white-canvas");
    $("pureWhiteBtn").classList.toggle("toggle-on",pure);
    toast(pure?"Pure White Canvas mode enabled":"Standard paper grid enabled");
  };

  function adjustBrushSize(delta){const input=$("sizeInput"),next=Math.max(1,Math.min(96,Number(input.value)+delta));input.value=String(next);$("sizeOutput").textContent=next+" px";renderBrushPreview();renderContextBar();if(hoverPoint&&(activeTool==="pencil"||activeTool==="eraser"))renderStage();}
  stage.addEventListener("touchstart",e=>{
    if(e.touches.length>=2){
      if(activeStroke){activeStroke=null;strokeBefore=null;renderStage();}
      const d=e.touches.length===2?Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY):0;
      const a=e.touches.length===2?Math.atan2(e.touches[1].clientY-e.touches[0].clientY,e.touches[1].clientX-e.touches[0].clientX)*180/Math.PI:0;
      touchGesture={maxTouches:Math.max(touchGesture?.maxTouches||0,e.touches.length),startTime:performance.now(),startDist:d,startZoom:zoom,startAngle:a,startViewAngle:viewAngleDeg,moved:false};
    }
  },{passive:true});
  stage.addEventListener("touchmove",e=>{
    if(touchGesture&&e.touches.length===2&&touchGesture.startDist>10){
      const d=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);
      if(Math.abs(d-touchGesture.startDist)>12){
        touchGesture.moved=true;
        autoFitZoom=false;
        updateZoom(touchGesture.startZoom*(d/touchGesture.startDist));
      }
      const a=Math.atan2(e.touches[1].clientY-e.touches[0].clientY,e.touches[1].clientX-e.touches[0].clientX)*180/Math.PI;
      let deltaA=a-touchGesture.startAngle;
      if(deltaA>180)deltaA-=360;
      if(deltaA<-180)deltaA+=360;
      if(Math.abs(deltaA)>6){
        touchGesture.moved=true;
        setViewAngle(touchGesture.startViewAngle+deltaA);
      }
    }
  },{passive:true});
  stage.addEventListener("touchend",e=>{
    if(touchGesture&&e.touches.length===0){
      const g=touchGesture;touchGesture=null;
      if(!g.moved&&performance.now()-g.startTime<300){
        if(g.maxTouches===2)undo();
        else if(g.maxTouches>=3)redo();
      }
    }
  });
  document.addEventListener("keydown",e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){
      e.preventDefault();
      if($("commandPaletteModal")?.classList.contains("open"))return;
      modals.openCommandPalette();
      return;
    }
    if(e.key==="Escape"){
      closeAllPopovers();
      if($("confirmModal").classList.contains("open")){$("modalCancel").click();return;}
      if(!document.querySelector(".af-dialog-backdrop.open")&&focusMode){toggleFocusMode(false);return;}
    }
    const tag=document.activeElement?.tagName;if(tag==="INPUT"||tag==="TEXTAREA"||tag==="SELECT")return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){e.preventDefault();e.shiftKey?redo():undo();return;}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="y"){e.preventDefault();redo();return;}
    if(e.code==="Space"){
      e.preventDefault();
      if(!e.repeat){spaceDown=true;spaceUsedForPan=false;$("canvasWrap").classList.add("pan-ready");}
      return;
    }
    if(e.key==="Tab"){e.preventDefault();toggleFocusMode();return;}
    if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==="m"){e.preventDefault();toggleTopbar();return;}
    if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==="t"){e.preventDefault();toggleTimelineCollapse();return;}
    if(e.key==="\\"||(e.altKey&&e.key.toLowerCase()==="i")){e.preventDefault();toggleInspector();return;}
    if(e.key==="?"){e.preventDefault();modals.openShortcuts();return;}
    if(e.altKey&&e.key==="ArrowLeft"){e.preventDefault();moveFrame(currentFrame,currentFrame-1);return;}
    if(e.altKey&&e.key==="ArrowRight"){e.preventDefault();moveFrame(currentFrame,currentFrame+1);return;}
    if(e.key==="ArrowLeft"||e.key===","){selectFrame(currentFrame-1);return;}
    if(e.key==="ArrowRight"||e.key==="."){selectFrame(currentFrame+1);return;}
    if(e.key==="["){e.preventDefault();adjustBrushSize(-2);return;}
    if(e.key==="]"){e.preventDefault();adjustBrushSize(2);return;}
    if(e.key.toLowerCase()==="f"){toggleViewFlip();return;}
    if(e.key.toLowerCase()==="o"){$("onionBtn")?.click();return;}
    if(e.key.toLowerCase()==="u"){toggleRulerGuide();return;}
    if(e.key.toLowerCase()==="b")setTool("pencil");
    if(e.key.toLowerCase()==="e"){e.preventDefault();toggleEraser();return;}
    if(e.key.toLowerCase()==="q"){e.preventDefault();openRadialPalette(window.innerWidth/2,window.innerHeight/2);return;}
    if(e.key.toLowerCase()==="g")setTool("bucket");
    if(e.key.toLowerCase()==="t")setTool("text");
    if(e.key.toLowerCase()==="k")setTool("rig");
    if(e.key.toLowerCase()==="v")setTool("select");
    if(e.key.toLowerCase()==="l")setTool("lasso");
    if(e.key.toLowerCase()==="w")setTool("wand");
    if(e.key.toLowerCase()==="i")setTool("eyedropper");
    if(e.key.toLowerCase()==="h")setTool("pan");
    if(e.key.toLowerCase()==="r")setTool("reference");
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="c"){e.preventDefault();copySelectedStrokes();return;}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="v"){e.preventDefault();pasteStrokes();return;}
    if(e.key==="Delete"||e.key==="Backspace"){e.preventDefault();deleteSelectedStroke();}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="d"){e.preventDefault();duplicateSelectedStroke();}
  });
  document.addEventListener("keyup",e=>{
    if(e.code==="Space"&&spaceDown){
      const tag=document.activeElement?.tagName;
      spaceDown=false;
      $("canvasWrap").classList.toggle("pan-ready",activeTool==="pan");
      if(tag!=="INPUT"&&tag!=="TEXTAREA"&&tag!=="SELECT"&&!spaceUsedForPan){
        playing?stopPlayback():startPlayback();
      }
      spaceUsedForPan=false;
    }
  });
  window.addEventListener("blur",()=>{spaceDown=false;spaceUsedForPan=false;$("canvasWrap").classList.toggle("pan-ready",activeTool==="pan");});
  window.addEventListener("beforeunload",e=>{if(dirty){persistLocalDraft();e.preventDefault();e.returnValue="";}});
  $("framesStrip").addEventListener("keydown",handleTimelineGridKeydown);
  try{
    const savedWs=localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if(savedWs&&savedWs!=="focus")applyWorkspacePreset(savedWs,false,true);
  }catch(_){}
  setSelection([]);
  renderAll();
  function readRecoveryFailure(){try{return parseRecoveryStatusRecord(localStorage.getItem(RECOVERY_STATUS_KEY));}catch(_){return null;}}
  function recoveryDate(value){if(!value)return "unknown time";const date=new Date(value);return Number.isNaN(date.getTime())?"unknown time":date.toLocaleString();}
  async function offerLocalRecovery(){
    try{
      const raw=localStorage.getItem(RECOVERY_KEY),failure=readRecoveryFailure();
      if(!raw){if(failure?.state==="too_large")toast(`The latest project "${failure.project_name||"Untitled animation"}" could not be stored in browser recovery. Download the project file to keep it.`);return;}
      const record=parseLocalRecovery(raw);
      const draft=normalizeProject(record.project);validateProject(draft);
      const savedAt=record.saved_at||draft.updated_at;
      let message=`AnimeForge found "${draft.name||"Untitled animation"}" saved locally at ${recoveryDate(savedAt)}. Recover this backup?`;
      let action="Recover draft";
      if(failure?.state==="too_large"){
        if(record.legacy){message=`The latest project "${failure.project_name||"Untitled animation"}" was too large for browser recovery. The available backup is an older-format project named "${draft.name||"Untitled animation"}" (saved ${recoveryDate(savedAt)}). Its project identity is unknown, so check that it is the correct project before recovering it.`;action="Review older backup";}
        else if(failure.project_id!==draft.project_id){message=`The latest project "${failure.project_name||"Untitled animation"}" was too large for browser recovery. The available backup is a different, older project: "${draft.name||"Untitled animation"}" (saved ${recoveryDate(savedAt)}). Recover that older project instead?`;action="Recover older project";}
        else{message=`The latest changes to "${draft.name||"Untitled animation"}" were too large for browser recovery. This is the earlier local backup from ${recoveryDate(savedAt)}. Recover that earlier version?`;action="Recover earlier version";}
      }
      const recover=await confirmDialog("Recover a local project?",message,action);
      if(recover){loadNormalizedProject(draft);dirty=true;$("saveStatus").textContent="Recovered local draft · save project file";$("saveStatus").classList.add("unsaved");toast("Local draft recovered · download a project copy");}
    }catch(err){
      const deleteBackup=await confirmDialog(
        "Local recovery backup could not be opened",
        "AnimeForge found a local backup but could not read or validate it. The backup has NOT been deleted. Keep it on this device so a later update can try again, or delete it permanently.",
        "Delete backup",
        "Keep backup"
      );
      if(deleteBackup){
        try{
          localStorage.removeItem(RECOVERY_KEY);
          localStorage.removeItem(RECOVERY_STATUS_KEY);
          toast("Unreadable local recovery backup deleted");
        }catch(_){
          toast("Could not delete the local recovery backup. It remains in browser storage.");
        }
      }else{
        toast("Local recovery backup kept on this device");
      }
    }
  }
  document.documentElement.dataset.animeforgeReady="true";
  if(new URLSearchParams(location.search).get("autostart")!=="1")offerLocalRecovery().then(()=>{updateQuickstartVisibility();appNavigation?.refreshRecentProjects();});
  else updateQuickstartVisibility();
})();
