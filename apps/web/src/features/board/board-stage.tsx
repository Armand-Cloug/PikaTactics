'use client';

import {
  BOARD_SIZE,
  DOCUMENT_LIMITS,
  addElementAtPhase,
  clampCoordinate,
  createId,
  elementsInLasso,
  isEditableLayer,
  nextPlayerLabel,
  removeElements,
  interpolateScene,
  resolveScene,
  simplifyPoints,
  translateAtPhase,
  updateElement,
  type BoardElement,
  type MapLevel,
} from '@pika-tactics/tactical-engine';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  Arrow,
  Circle,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  RegularPolygon,
  Stage,
  Text,
} from 'react-konva';
import type { Locale } from '@pika-tactics/types';
import type { MapDetail } from '@/lib/api-types';
import { useSession } from '../collab/session-context';
import { BOARD_COLORS, GRENADE_STYLE, SIDE_COLORS, SURFACE } from './palette';
import { selectDocument, useBoard, useBoardApi, type Peer } from './store';

type Point = { x: number; y: number };
type Draft =
  | { kind: 'path'; points: number[] }
  | { kind: 'arrow'; from: Point; to: Point }
  | { kind: 'zone'; center: Point; radius: number }
  | { kind: 'grenade'; from: Point; to: Point }
  | { kind: 'pan'; pointer: Point; view: { x: number; y: number } }
  | { kind: 'lasso'; points: number[]; additive: boolean }
  | null;

interface TextDraft {
  x: number;
  y: number;
  id: string | null;
  value: string;
}

const FONT_SANS = "'DM Sans', ui-sans-serif, system-ui, sans-serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, monospace";
const FONT_DISPLAY = "'Barlow Condensed', 'Arial Narrow', sans-serif";

function useHtmlImage(url: string | null): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!url) return;
    const next = new window.Image();
    next.onload = () => setImage(next);
    next.src = url;
    return () => {
      next.onload = null;
    };
  }, [url]);
  return url ? image : null;
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/** Boîte englobante (repère du tableau) pour la surbrillance de sélection. */
function bounds(element: BoardElement): { x: number; y: number; width: number; height: number } {
  const pad = 6;
  switch (element.type) {
    case 'player':
      return { x: element.x - 20, y: element.y - 20, width: 40, height: 40 };
    case 'object':
      return { x: element.x - 18, y: element.y - 14, width: 36, height: 28 };
    case 'zone':
      return {
        x: element.x - element.radius - pad,
        y: element.y - element.radius - pad,
        width: (element.radius + pad) * 2,
        height: (element.radius + pad) * 2,
      };
    case 'grenade': {
      const radius = GRENADE_STYLE[element.kind].radius + pad;
      const xs = [element.x - radius, element.x + radius];
      const ys = [element.y - radius, element.y + radius];
      if (element.from) {
        xs.push(element.from.x - 8, element.from.x + 8);
        ys.push(element.from.y - 8, element.from.y + 8);
      }
      return box(xs, ys);
    }
    case 'path': {
      const xs = element.points.filter((_, index) => index % 2 === 0);
      const ys = element.points.filter((_, index) => index % 2 === 1);
      const grow = element.width + pad + (element.arrow ? 10 : 0);
      return box(
        [Math.min(...xs) - grow, Math.max(...xs) + grow],
        [Math.min(...ys) - grow, Math.max(...ys) + grow],
      );
    }
    case 'text':
      return {
        x: element.x - pad,
        y: element.y - pad,
        width: element.text.length * element.size * 0.56 + pad * 2,
        height: element.size * 1.25 + pad * 2,
      };
  }
}

function box(xs: number[], ys: number[]) {
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function ElementShape({ element }: { element: BoardElement }) {
  switch (element.type) {
    case 'player': {
      const color = SIDE_COLORS[element.side];
      const angle = element.rotation;
      return (
        <>
          {angle !== null ? (
            <RegularPolygon
              sides={3}
              radius={7}
              x={element.x + Math.sin((angle * Math.PI) / 180) * 21}
              y={element.y - Math.cos((angle * Math.PI) / 180) * 21}
              rotation={angle}
              fill={color}
              stroke={SURFACE.bg}
              strokeWidth={1.5}
            />
          ) : null}
          <Circle
            x={element.x}
            y={element.y}
            radius={15}
            fill={color}
            stroke={SURFACE.bg}
            strokeWidth={2.5}
            shadowColor="#000"
            shadowBlur={6}
            shadowOpacity={0.6}
          />
          {element.label ? (
            <Text
              x={element.x - 15}
              y={element.y - 8}
              width={30}
              align="center"
              text={element.label}
              fontSize={element.label.length > 2 ? 11 : 15}
              fontFamily={FONT_MONO}
              fontStyle="bold"
              fill="#ffffff"
              listening={false}
            />
          ) : null}
        </>
      );
    }
    case 'object':
      if (element.kind === 'marker') {
        return (
          <>
            <Circle x={element.x} y={element.y} radius={13} fill="rgba(11,15,20,0.55)" />
            <Line
              points={[element.x - 9, element.y - 9, element.x + 9, element.y + 9]}
              stroke={SURFACE.accent}
              strokeWidth={4}
              lineCap="round"
            />
            <Line
              points={[element.x + 9, element.y - 9, element.x - 9, element.y + 9]}
              stroke={SURFACE.accent}
              strokeWidth={4}
              lineCap="round"
            />
          </>
        );
      }
      return (
        <>
          <Rect
            x={element.x - 16}
            y={element.y - 11}
            width={32}
            height={22}
            cornerRadius={3}
            fill={element.kind === 'bomb' ? '#7f1d1d' : '#1e3a8a'}
            stroke={element.kind === 'bomb' ? '#ef4444' : '#60a5fa'}
            strokeWidth={2}
          />
          <Text
            x={element.x - 16}
            y={element.y - 6}
            width={32}
            align="center"
            text={element.kind === 'bomb' ? 'C4' : 'KIT'}
            fontSize={12}
            fontFamily={FONT_MONO}
            fontStyle="bold"
            fill="#ffffff"
            listening={false}
          />
        </>
      );
    case 'grenade': {
      const style = GRENADE_STYLE[element.kind];
      return (
        <>
          {element.from ? (
            <>
              <Line
                points={[element.from.x, element.from.y, element.x, element.y]}
                stroke="rgba(241,245,249,0.75)"
                strokeWidth={2}
                dash={[6, 6]}
              />
              <Circle
                x={element.from.x}
                y={element.from.y}
                radius={5}
                fill={SURFACE.bg}
                stroke="rgba(241,245,249,0.9)"
                strokeWidth={2}
              />
            </>
          ) : null}
          <Circle
            x={element.x}
            y={element.y}
            radius={style.radius}
            fill={style.fill}
            stroke={style.stroke}
            strokeWidth={2}
            dash={element.kind === 'decoy' ? [4, 4] : undefined}
          />
          <Text
            x={element.x - 16}
            y={element.y - 7}
            width={32}
            align="center"
            text={style.letter}
            fontSize={13}
            fontFamily={FONT_DISPLAY}
            fontStyle="bold"
            fill="#ffffff"
            shadowColor="#000"
            shadowBlur={3}
            shadowOpacity={0.9}
            listening={false}
          />
        </>
      );
    }
    case 'path': {
      const common = {
        points: element.points,
        stroke: BOARD_COLORS[element.color],
        strokeWidth: element.width,
        lineCap: 'round' as const,
        lineJoin: 'round' as const,
        tension: element.points.length > 4 ? 0.35 : 0,
        dash: element.dashed ? [element.width * 3, element.width * 2.5] : undefined,
        hitStrokeWidth: Math.max(16, element.width + 10),
        shadowColor: '#000',
        shadowBlur: 3,
        shadowOpacity: 0.6,
      };
      return element.arrow ? (
        <Arrow
          {...common}
          fill={BOARD_COLORS[element.color]}
          pointerLength={element.width * 2.5 + 6}
          pointerWidth={element.width * 2.5 + 6}
        />
      ) : (
        <Line {...common} />
      );
    }
    case 'text':
      return (
        <Text
          x={element.x}
          y={element.y}
          text={element.text}
          fontSize={element.size}
          fontFamily={FONT_SANS}
          fontStyle="bold"
          fill={BOARD_COLORS[element.color]}
          shadowColor="#000"
          shadowBlur={5}
          shadowOpacity={0.95}
        />
      );
    case 'zone':
      return (
        <Circle
          x={element.x}
          y={element.y}
          radius={element.radius}
          fill={`${BOARD_COLORS[element.color]}2e`}
          stroke={BOARD_COLORS[element.color]}
          strokeWidth={2}
          dash={[10, 6]}
        />
      );
  }
}

function MapBackground({
  map,
  locale,
  showCallouts,
  zoom,
}: {
  map: MapDetail;
  locale: Locale;
  showCallouts: boolean;
  zoom: number;
}) {
  const level = useBoard((state) => state.level);
  const image = useHtmlImage((level === 'lower' ? map.lower?.url : map.background?.url) ?? null);
  const grid = useMemo(() => {
    const lines: number[][] = [];
    for (let step = 64; step < BOARD_SIZE; step += 64) {
      lines.push([step, 0, step, BOARD_SIZE], [0, step, BOARD_SIZE, step]);
    }
    return lines;
  }, []);
  const font = 13 / Math.sqrt(zoom);
  const zoneFill = {
    bombsite: 'rgba(245,158,11,0.14)',
    'ct-spawn': 'rgba(59,130,246,0.16)',
    't-spawn': 'rgba(217,119,6,0.16)',
    area: 'rgba(148,163,184,0.06)',
  } as const;
  const zoneStroke = {
    bombsite: '#f59e0b',
    'ct-spawn': '#3b82f6',
    't-spawn': '#d97706',
    area: SURFACE.lineStrong,
  } as const;

  return (
    <Layer listening={false}>
      <Rect width={BOARD_SIZE} height={BOARD_SIZE} fill={SURFACE.bg} />
      {grid.map((points, index) => (
        <Line key={index} points={points} stroke="rgba(148,163,184,0.06)" strokeWidth={1} />
      ))}
      {image ? <KonvaImage image={image} width={BOARD_SIZE} height={BOARD_SIZE} /> : null}
      {map.vector ? (
        <>
          <Line
            points={map.vector.outline.flat()}
            closed
            fill={SURFACE.bg2}
            stroke={SURFACE.lineStrong}
            strokeWidth={2}
          />
          {map.vector.areas.map((area) => (
            <Line
              key={area.id}
              points={area.polygon.flat()}
              closed
              fill={SURFACE.raised}
              stroke={SURFACE.line}
              strokeWidth={1.5}
            />
          ))}
          {map.vector.zones.map((zone) => (
            <Line
              key={zone.id}
              points={zone.polygon.flat()}
              closed
              fill={zoneFill[zone.type]}
              stroke={zoneStroke[zone.type]}
              strokeWidth={2}
              dash={zone.type === 'area' ? undefined : [8, 6]}
            />
          ))}
          {map.vector.zones
            .filter((zone) => zone.type !== 'area')
            .map((zone) => {
              const xs = zone.polygon.map(([x]) => x);
              const ys = zone.polygon.map(([, y]) => y);
              const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
              const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
              return (
                <Text
                  key={`${zone.id}-label`}
                  x={cx - 100}
                  y={cy - 12}
                  width={200}
                  align="center"
                  text={zone.label[locale].toUpperCase()}
                  fontSize={22}
                  fontFamily={FONT_DISPLAY}
                  fontStyle="bold"
                  letterSpacing={2}
                  fill="rgba(241,245,249,0.35)"
                />
              );
            })}
        </>
      ) : null}
      {showCallouts
        ? map.callouts.map((callout) => (
            <Text
              key={callout.id}
              x={callout.x - 90}
              y={callout.y - font / 2}
              width={180}
              align="center"
              text={callout.label[locale]}
              fontSize={font}
              fontFamily={FONT_SANS}
              fontStyle="600"
              fill="rgba(226,232,240,0.88)"
              shadowColor="#000"
              shadowBlur={4}
              shadowOpacity={1}
            />
          ))
        : null}
    </Layer>
  );
}

/**
 * Présence des autres participants (éditeur) : sélections et curseurs, dans
 * la couleur de chacun, sur l'étage affiché.
 */
function RemotePresence({
  peers,
  scene,
  level,
  scale,
}: {
  peers: Peer[];
  scene: BoardElement[];
  level: MapLevel;
  scale: number;
}) {
  const byId = useMemo(() => new Map(scene.map((element) => [element.id, element])), [scene]);
  const editors = peers.filter((peer) => peer.mode === 'edit');
  return (
    <Layer listening={false}>
      {editors.flatMap((peer) =>
        (peer.selection ?? []).flatMap((id) => {
          const element = byId.get(id);
          if (!element) return [];
          return [
            <Rect
              key={`${peer.clientId}-${id}`}
              {...bounds(element)}
              stroke={peer.user.color}
              strokeWidth={2 / scale}
              cornerRadius={2}
              opacity={0.9}
            />,
          ];
        }),
      )}
      {editors.map((peer) =>
        peer.cursor && peer.cursor.level === level ? (
          <Group
            key={peer.clientId}
            x={peer.cursor.x}
            y={peer.cursor.y}
            scaleX={1 / scale}
            scaleY={1 / scale}
          >
            <Line
              points={[0, 0, 0, 16, 4.5, 12, 7.5, 19, 10, 18, 7, 11, 12.5, 11]}
              closed
              fill={peer.user.color}
              stroke="#0B0F14"
              strokeWidth={1.2}
            />
            <Rect
              x={12}
              y={18}
              width={Math.min(160, peer.user.name.length * 7 + 12)}
              height={18}
              fill={peer.user.color}
              cornerRadius={3}
            />
            <Text
              x={18}
              y={21}
              width={Math.min(160, peer.user.name.length * 7 + 12) - 10}
              text={peer.user.name}
              fontSize={12}
              fontFamily={FONT_SANS}
              fontStyle="600"
              fill="#0B0F14"
              ellipsis
              wrap="none"
            />
          </Group>
        ) : null,
      )}
    </Layer>
  );
}

export default function BoardStage({
  map,
  locale,
  ariaLabel,
  textPlaceholder,
  onLimit,
  interactive = true,
}: {
  map: MapDetail;
  locale: Locale;
  ariaLabel: string;
  textPlaceholder: string;
  onLimit: () => void;
  /** false : présentation (Briefing), ni sélection ni raccourci, vue seulement. */
  interactive?: boolean;
}) {
  const api = useBoardApi();
  const document = useBoard(selectDocument);
  const tool = useBoard((state) => state.tool);
  const selection = useBoard((state) => state.selection);
  const view = useBoard((state) => state.view);
  const readOnly = useBoard((state) => state.readOnly);
  const showCallouts = useBoard((state) => state.showCallouts);
  const phaseIndex = useBoard((state) => state.phaseIndex);
  const branchId = useBoard((state) => state.branchId);
  const level = useBoard((state) => state.level);
  const playback = useBoard((state) => state.playback);
  const peers = useBoard((state) => state.peers);
  const sessionRef = useSession();
  // État affiché : phase courante, ou transition interpolée pendant la lecture,
  // limité à l'étage affiché.
  const scene = useMemo(
    () =>
      (playback
        ? interpolateScene(document, playback.toIndex, playback.progress, branchId)
        : resolveScene(document, phaseIndex, branchId)
      ).filter((element) => element.level === level),
    [document, phaseIndex, branchId, level, playback],
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<string, Konva.Group>());
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [draft, setDraft] = useState<Draft>(null);
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const [dragging, setDragging] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setSize({
        width: Math.floor(entry.contentRect.width),
        height: Math.floor(entry.contentRect.height),
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!interactive) return;
    const down = (event: KeyboardEvent) => {
      if (event.code === 'Space' && !isTypingTarget(event.target)) {
        event.preventDefault();
        setSpaceHeld(true);
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpaceHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [interactive]);

  const fit = Math.max(0.05, Math.min(size.width, size.height) / BOARD_SIZE);
  const scale = fit * view.zoom;
  const baseX = (size.width - BOARD_SIZE * scale) / 2;
  const baseY = (size.height - BOARD_SIZE * scale) / 2;
  const stageX = baseX + view.x;
  const stageY = baseY + view.y;

  const panning = tool === 'pan' || spaceHeld;
  const editable = !readOnly && !playback;

  function boardPoint(stage: Konva.Stage): Point | null {
    const point = stage.getRelativePointerPosition();
    if (!point) return null;
    return { x: clampCoordinate(point.x), y: clampCoordinate(point.y) };
  }

  function place(element: BoardElement) {
    const state = api.getState();
    const current = state.document;
    if (current.elements.length >= DOCUMENT_LIMITS.elements) {
      onLimit();
      return;
    }
    if (!isEditableLayer(current, element.layerId)) return;
    // Posé sur l'étage affiché.
    const placed = state.level === 'main' ? element : { ...element, level: state.level };
    state.apply(addElementAtPhase(current, state.phaseIndex, placed, state.branchId));
  }

  function onPointerDown(event: KonvaEventObject<MouseEvent | TouchEvent>) {
    const stage = event.target.getStage();
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    const point = boardPoint(stage);
    if (!pointer || !point) return;
    const middle = 'button' in event.evt && event.evt.button === 1;
    const onElement = Boolean(event.target.findAncestor('.element', true));
    if (panning || middle || (tool === 'select' && !onElement) || (!editable && !onElement)) {
      if (tool === 'select' && !onElement && !middle && !spaceHeld) api.getState().select([]);
      setDraft({ kind: 'pan', pointer, view: { x: view.x, y: view.y } });
      return;
    }
    if (!editable) return;
    const state = api.getState();
    const layerId = state.activeLayerId;
    switch (tool) {
      case 'lasso':
        setDraft({
          kind: 'lasso',
          points: [point.x, point.y],
          additive: 'shiftKey' in event.evt && event.evt.shiftKey,
        });
        break;
      case 'player':
        place({
          id: createId(),
          layerId,
          type: 'player',
          side: state.options.side,
          label: nextPlayerLabel(state.document, state.options.side),
          x: point.x,
          y: point.y,
          rotation: null,
        });
        break;
      case 'object':
        place({
          id: createId(),
          layerId,
          type: 'object',
          kind: state.options.objectKind,
          ...point,
        });
        break;
      case 'grenade':
        setDraft({ kind: 'grenade', from: point, to: point });
        break;
      case 'draw':
        setDraft({ kind: 'path', points: [point.x, point.y] });
        break;
      case 'arrow':
        setDraft({ kind: 'arrow', from: point, to: point });
        break;
      case 'zone':
        setDraft({ kind: 'zone', center: point, radius: 0 });
        break;
      case 'text':
        event.evt.preventDefault();
        setTextDraft({ x: point.x, y: point.y, id: null, value: '' });
        break;
      default:
        break;
    }
  }

  function onPointerMove(event: KonvaEventObject<MouseEvent | TouchEvent>) {
    const stage = event.target.getStage();
    if (!stage) return;
    // Curseur partagé avec les autres participants.
    if (interactive) sessionRef.current?.cursor(boardPoint(stage));
    if (!draft) return;
    if (draft.kind === 'pan') {
      const pointer = stage.getPointerPosition();
      if (!pointer) return;
      api.getState().setView({
        x: draft.view.x + pointer.x - draft.pointer.x,
        y: draft.view.y + pointer.y - draft.pointer.y,
      });
      return;
    }
    const point = boardPoint(stage);
    if (!point) return;
    if (draft.kind === 'lasso') {
      const last = draft.points.slice(-2);
      if (Math.hypot(point.x - (last[0] ?? 0), point.y - (last[1] ?? 0)) < 4 / view.zoom) return;
      if (draft.points.length >= 2000) return;
      setDraft({ ...draft, points: [...draft.points, point.x, point.y] });
    } else if (draft.kind === 'path') {
      const last = draft.points.slice(-2);
      if (Math.hypot(point.x - (last[0] ?? 0), point.y - (last[1] ?? 0)) < 2 / view.zoom) return;
      if (draft.points.length >= DOCUMENT_LIMITS.pathPoints * 4) return;
      setDraft({ kind: 'path', points: [...draft.points, point.x, point.y] });
    } else if (draft.kind === 'arrow' || draft.kind === 'grenade') {
      setDraft({ ...draft, to: point });
    } else if (draft.kind === 'zone') {
      setDraft({
        ...draft,
        radius: Math.min(
          BOARD_SIZE / 2,
          Math.hypot(point.x - draft.center.x, point.y - draft.center.y),
        ),
      });
    }
  }

  function onPointerUp() {
    if (!draft) return;
    const state = api.getState();
    const layerId = state.activeLayerId;
    const { options } = state;
    if (draft.kind === 'lasso') {
      // Éléments des calques visibles, sur l'étage et à la phase affichés.
      const visible = new Set(
        state.document.layers.filter((layer) => layer.visible).map((layer) => layer.id),
      );
      const found = elementsInLasso(
        scene.filter((element) => visible.has(element.layerId)),
        draft.points,
      );
      const next = draft.additive ? [...new Set([...state.selection, ...found])] : found;
      state.select(next);
      if (found.length > 0) state.setTool('select');
      setDraft(null);
      return;
    }
    if (draft.kind === 'path') {
      const points = simplifyPoints(draft.points, 3);
      if (points.length >= 4) {
        place({
          id: createId(),
          layerId,
          type: 'path',
          points,
          color: options.color,
          width: options.width,
          dashed: options.dashed,
          arrow: options.arrowHead,
        });
      }
    } else if (draft.kind === 'arrow') {
      if (Math.hypot(draft.to.x - draft.from.x, draft.to.y - draft.from.y) >= 8) {
        place({
          id: createId(),
          layerId,
          type: 'path',
          points: [draft.from.x, draft.from.y, draft.to.x, draft.to.y],
          color: options.color,
          width: options.width,
          dashed: options.dashed,
          arrow: true,
        });
      }
    } else if (draft.kind === 'grenade') {
      const thrown = Math.hypot(draft.to.x - draft.from.x, draft.to.y - draft.from.y) >= 12;
      place({
        id: createId(),
        layerId,
        type: 'grenade',
        kind: options.grenadeKind,
        x: draft.to.x,
        y: draft.to.y,
        from: thrown ? draft.from : null,
      });
    } else if (draft.kind === 'zone') {
      place({
        id: createId(),
        layerId,
        type: 'zone',
        x: draft.center.x,
        y: draft.center.y,
        radius: Math.max(16, Math.round(draft.radius)),
        color: options.color,
      });
    }
    setDraft(null);
  }

  function onWheel(event: KonvaEventObject<WheelEvent>) {
    event.evt.preventDefault();
    const stage = event.target.getStage();
    const pointer = stage?.getPointerPosition();
    if (!pointer) return;
    const factor = event.evt.deltaY < 0 ? 1.12 : 1 / 1.12;
    const zoom = Math.min(8, Math.max(0.5, view.zoom * factor));
    const nextScale = fit * zoom;
    const boardX = (pointer.x - stageX) / scale;
    const boardY = (pointer.y - stageY) / scale;
    const nextBaseX = (size.width - BOARD_SIZE * nextScale) / 2;
    const nextBaseY = (size.height - BOARD_SIZE * nextScale) / 2;
    api.getState().setView({
      zoom,
      x: pointer.x - boardX * nextScale - nextBaseX,
      y: pointer.y - boardY * nextScale - nextBaseY,
    });
  }

  function onElementDown(event: KonvaEventObject<MouseEvent | TouchEvent>, element: BoardElement) {
    if (panning) return;
    const state = api.getState();
    if (tool === 'eraser' && editable) {
      event.cancelBubble = true;
      if (isEditableLayer(state.document, element.layerId)) {
        state.apply(removeElements(state.document, [element.id]));
      }
      return;
    }
    if (tool !== 'select') return;
    event.cancelBubble = true;
    const shift = 'shiftKey' in event.evt && event.evt.shiftKey;
    if (shift) state.toggleSelection(element.id);
    else if (!state.selection.includes(element.id)) state.select([element.id]);
  }

  function movingIds(id: string): string[] {
    const { selection: selected } = api.getState();
    return selected.includes(id) ? selected : [id];
  }

  function onDragMove(event: KonvaEventObject<DragEvent>, id: string) {
    const { x, y } = event.target.position();
    for (const other of movingIds(id)) {
      if (other !== id) nodes.current.get(other)?.position({ x, y });
    }
  }

  function onDragEnd(event: KonvaEventObject<DragEvent>, id: string) {
    const { x, y } = event.target.position();
    const ids = movingIds(id);
    for (const other of ids) nodes.current.get(other)?.position({ x: 0, y: 0 });
    setDragging(false);
    const state = api.getState();
    state.apply(
      translateAtPhase(
        state.document,
        state.phaseIndex,
        ids,
        Math.round(x),
        Math.round(y),
        state.branchId,
      ),
    );
  }

  function onElementDoubleClick(element: BoardElement) {
    if (element.type !== 'text' || !editable) return;
    if (!isEditableLayer(api.getState().document, element.layerId)) return;
    setTextDraft({ x: element.x, y: element.y, id: element.id, value: element.text });
  }

  function commitText() {
    if (!textDraft) return;
    const value = textDraft.value.replace(/\s+/g, ' ').trim().slice(0, DOCUMENT_LIMITS.text);
    const state = api.getState();
    if (textDraft.id) {
      const next = value
        ? updateElement(state.document, textDraft.id, { text: value })
        : removeElements(state.document, [textDraft.id]);
      state.apply(next);
    } else if (value) {
      place({
        id: createId(),
        layerId: state.activeLayerId,
        type: 'text',
        x: textDraft.x,
        y: textDraft.y,
        text: value,
        color: state.options.color,
        size: state.options.textSize,
      });
    }
    setTextDraft(null);
  }

  function onTextKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitText();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setTextDraft(null);
    }
  }

  const cursor = panning
    ? draft?.kind === 'pan'
      ? 'grabbing'
      : 'grab'
    : tool === 'select'
      ? 'default'
      : tool === 'eraser'
        ? 'not-allowed'
        : tool === 'text'
          ? 'text'
          : 'crosshair';

  const layerById = new Map(document.layers.map((layer) => [layer.id, layer]));
  const selected = new Set(selection);
  const options = useBoard((state) => state.options);

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-bg"
      style={{ cursor }}
      role="img"
      aria-label={ariaLabel}
    >
      {size.width > 0 ? (
        <Stage
          width={size.width}
          height={size.height}
          scaleX={scale}
          scaleY={scale}
          x={stageX}
          y={stageY}
          onMouseDown={onPointerDown}
          onTouchStart={onPointerDown}
          onMouseMove={onPointerMove}
          onTouchMove={onPointerMove}
          onMouseUp={onPointerUp}
          onTouchEnd={onPointerUp}
          onMouseLeave={() => {
            sessionRef.current?.cursor(null);
            onPointerUp();
          }}
          onWheel={onWheel}
        >
          <MapBackground map={map} locale={locale} showCallouts={showCallouts} zoom={view.zoom} />
          <Layer>
            {document.layers.map((layer) =>
              layer.visible ? (
                <Group key={layer.id}>
                  {scene
                    .filter(
                      (element) => element.layerId === layer.id && (editable || !element.hidden),
                    )
                    .map((element) => {
                      const canDrag = editable && tool === 'select' && !panning && !layer.locked;
                      return (
                        <Group
                          key={element.id}
                          name="element"
                          listening={interactive}
                          ref={(node) => {
                            if (node) nodes.current.set(element.id, node);
                            else nodes.current.delete(element.id);
                          }}
                          draggable={canDrag}
                          onMouseDown={(event) => onElementDown(event, element)}
                          onTouchStart={(event) => onElementDown(event, element)}
                          onDblClick={() => onElementDoubleClick(element)}
                          onDblTap={() => onElementDoubleClick(element)}
                          onDragStart={() => setDragging(true)}
                          onDragMove={(event) => onDragMove(event, element.id)}
                          onDragEnd={(event) => onDragEnd(event, element.id)}
                          opacity={
                            element.opacity *
                            (layer.locked ? 0.85 : 1) *
                            (element.hidden ? 0.25 : 1)
                          }
                        >
                          <ElementShape element={element} />
                        </Group>
                      );
                    })}
                </Group>
              ) : null,
            )}
          </Layer>
          {interactive && peers.length > 0 ? (
            <RemotePresence peers={peers} scene={scene} level={level} scale={scale} />
          ) : null}
          <Layer listening={false}>
            {!dragging && interactive
              ? scene
                  .filter(
                    (element) =>
                      selected.has(element.id) && layerById.get(element.layerId)?.visible,
                  )
                  .map((element) => (
                    <Rect
                      key={element.id}
                      {...bounds(element)}
                      stroke={SURFACE.accent}
                      strokeWidth={1.5 / scale}
                      dash={[6 / scale, 4 / scale]}
                      cornerRadius={2}
                    />
                  ))
              : null}
            {draft?.kind === 'path' && draft.points.length >= 4 ? (
              <Line
                points={draft.points}
                stroke={BOARD_COLORS[options.color]}
                strokeWidth={options.width}
                lineCap="round"
                lineJoin="round"
                dash={options.dashed ? [options.width * 3, options.width * 2.5] : undefined}
                opacity={0.8}
              />
            ) : null}
            {draft?.kind === 'arrow' ? (
              <Arrow
                points={[draft.from.x, draft.from.y, draft.to.x, draft.to.y]}
                stroke={BOARD_COLORS[options.color]}
                fill={BOARD_COLORS[options.color]}
                strokeWidth={options.width}
                pointerLength={options.width * 2.5 + 6}
                pointerWidth={options.width * 2.5 + 6}
                dash={options.dashed ? [options.width * 3, options.width * 2.5] : undefined}
                opacity={0.8}
              />
            ) : null}
            {draft?.kind === 'lasso' && draft.points.length >= 4 ? (
              <Line
                points={draft.points}
                closed
                stroke={SURFACE.accent}
                strokeWidth={1.5 / scale}
                dash={[6 / scale, 4 / scale]}
                fill="rgba(245, 158, 11, 0.08)"
              />
            ) : null}
            {draft?.kind === 'grenade' ? (
              <>
                <Line
                  points={[draft.from.x, draft.from.y, draft.to.x, draft.to.y]}
                  stroke="rgba(241,245,249,0.75)"
                  strokeWidth={2}
                  dash={[6, 6]}
                />
                <Circle
                  x={draft.to.x}
                  y={draft.to.y}
                  radius={GRENADE_STYLE[options.grenadeKind].radius}
                  stroke={GRENADE_STYLE[options.grenadeKind].stroke}
                  fill={GRENADE_STYLE[options.grenadeKind].fill}
                  strokeWidth={2}
                />
              </>
            ) : null}
            {draft?.kind === 'zone' ? (
              <Circle
                x={draft.center.x}
                y={draft.center.y}
                radius={Math.max(4, draft.radius)}
                stroke={BOARD_COLORS[options.color]}
                fill={`${BOARD_COLORS[options.color]}2e`}
                strokeWidth={2}
                dash={[10, 6]}
              />
            ) : null}
          </Layer>
        </Stage>
      ) : null}
      {textDraft ? (
        <input
          autoFocus
          aria-label={textPlaceholder}
          placeholder={textPlaceholder}
          value={textDraft.value}
          maxLength={DOCUMENT_LIMITS.text}
          onChange={(event) => setTextDraft({ ...textDraft, value: event.target.value })}
          onKeyDown={onTextKey}
          onBlur={commitText}
          className="absolute z-10 h-8 w-64 rounded-sm border border-accent bg-bg-2 px-2 text-sm text-fg shadow-pop outline-none"
          style={{
            left: Math.min(size.width - 260, Math.max(4, stageX + textDraft.x * scale)),
            top: Math.min(size.height - 36, Math.max(4, stageY + textDraft.y * scale)),
          }}
        />
      ) : null}
    </div>
  );
}
