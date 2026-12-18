'use client';

import {
  COLORS,
  DOCUMENT_LIMITS,
  GRENADE_KINDS,
  OBJECT_KINDS,
  SIDES,
  ALIGN_MODES,
  addLayer,
  alignElements,
  clearKeyframes,
  distributeElements,
  duplicateElements,
  hasKeyframe,
  isBranchOrigin,
  isEditableLayer,
  moveLayer,
  movePhase,
  removeElements,
  removeLayer,
  removeBranch,
  removePhase,
  renameBranch,
  reorderElement,
  resolveScene,
  setHiddenAtPhase,
  setLevelAtPhase,
  setRotationAtPhase,
  updateElement,
  updateLayer,
  updatePhase,
  type AlignMode,
  type BoardColor,
  type BoardElement,
  type ElementPatch,
  type MapLevel,
} from '@pika-tactics/tactical-engine';
import { Button, Input, Label, NativeSelect, Textarea, cn } from '@pika-tactics/ui';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDownToLine,
  ArrowUpToLine,
  BringToFront,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  GitBranch,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Plus,
  RotateCcw,
  SendToBack,
  Trash2,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { useLinkedLineup } from '../lineups/lineup-quick-view';
import { Link } from '@/i18n/navigation';
import { BOARD_COLORS } from './palette';
import { selectDocument, useBoard, useBoardApi, useTrack, type Tool } from './store';

export function PanelSection({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="border-b border-line px-4 py-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-display text-xs font-bold uppercase tracking-[0.16em] text-fg-2">
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="grid grid-cols-[6.5rem_1fr] items-center gap-2">
      <Label htmlFor={id} className="text-xs text-fg-2">
        {label}
      </Label>
      {children(id)}
    </div>
  );
}

function ColorPicker({
  value,
  onChange,
  disabled,
}: {
  value: BoardColor;
  onChange: (color: BoardColor) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('board');
  return (
    <div role="radiogroup" aria-label={t('color')} className="flex flex-wrap gap-1.5">
      {COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={t(`colors.${color}`)}
          title={t(`colors.${color}`)}
          disabled={disabled}
          onClick={() => onChange(color)}
          className={cn(
            'size-6 rounded-sm border-2 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40',
            value === color ? 'scale-110 border-fg' : 'border-transparent',
          )}
          style={{ backgroundColor: BOARD_COLORS[color] }}
        />
      ))}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-fg">
      <input
        type="checkbox"
        className="size-4 accent-[var(--color-accent)]"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

/** Champ texte validé à la sortie (une seule entrée d'historique par saisie). */
function CommitInput({
  value,
  maxLength,
  onCommit,
  disabled,
  id,
  className,
}: {
  value: string;
  maxLength: number;
  onCommit: (value: string) => void;
  disabled?: boolean;
  id?: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [source, setSource] = useState(value);
  // Valeur externe modifiée (annuler, autre élément) : le brouillon la reprend.
  if (source !== value) {
    setSource(value);
    setDraft(value);
  }
  return (
    <Input
      id={id}
      value={draft}
      maxLength={maxLength}
      disabled={disabled}
      className={cn('h-8 text-sm', className)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
        if (event.key === 'Escape') {
          setDraft(value);
          (event.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

const TOOLS_WITH_OPTIONS: readonly Tool[] = [
  'player',
  'object',
  'grenade',
  'draw',
  'arrow',
  'text',
  'zone',
];

export function ToolOptionsPanel() {
  const t = useTranslations('board');
  const ts = useTranslations('strategies');
  const tool = useBoard((state) => state.tool);
  const options = useBoard((state) => state.options);
  const setOptions = useBoard((state) => state.setOptions);
  if (!TOOLS_WITH_OPTIONS.includes(tool)) return null;
  return (
    <PanelSection title={t('options')}>
      <p className="mb-3 text-xs text-fg-2">{t(`toolHints.${tool}`)}</p>
      <div className="grid gap-2.5">
        {tool === 'player' ? (
          <Row label={ts('sideLabel')}>
            {(id) => (
              <NativeSelect
                id={id}
                className="h-8 text-sm"
                value={options.side}
                onChange={(event) => setOptions({ side: event.target.value as 'T' | 'CT' })}
              >
                {SIDES.map((side) => (
                  <option key={side} value={side}>
                    {ts(`sideLong.${side}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Row>
        ) : null}
        {tool === 'object' ? (
          <Row label={t('tools.object')}>
            {(id) => (
              <NativeSelect
                id={id}
                className="h-8 text-sm"
                value={options.objectKind}
                onChange={(event) =>
                  setOptions({ objectKind: event.target.value as (typeof OBJECT_KINDS)[number] })
                }
              >
                {OBJECT_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`objects.${kind}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Row>
        ) : null}
        {tool === 'grenade' ? (
          <Row label={t('tools.grenade')}>
            {(id) => (
              <NativeSelect
                id={id}
                className="h-8 text-sm"
                value={options.grenadeKind}
                onChange={(event) =>
                  setOptions({ grenadeKind: event.target.value as (typeof GRENADE_KINDS)[number] })
                }
              >
                {GRENADE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`grenades.${kind}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Row>
        ) : null}
        {['draw', 'arrow', 'text', 'zone'].includes(tool) ? (
          <div className="grid gap-1.5">
            <span className="text-xs text-fg-2">{t('color')}</span>
            <ColorPicker value={options.color} onChange={(color) => setOptions({ color })} />
          </div>
        ) : null}
        {tool === 'draw' || tool === 'arrow' ? (
          <>
            <Row label={t('width')}>
              {(id) => (
                <input
                  id={id}
                  type="range"
                  min={1}
                  max={12}
                  value={options.width}
                  onChange={(event) => setOptions({ width: Number(event.target.value) })}
                  className="accent-[var(--color-accent)]"
                />
              )}
            </Row>
            <Toggle
              label={t('dashed')}
              checked={options.dashed}
              onChange={(dashed) => setOptions({ dashed })}
            />
            {tool === 'draw' ? (
              <Toggle
                label={t('arrowHead')}
                checked={options.arrowHead}
                onChange={(arrowHead) => setOptions({ arrowHead })}
              />
            ) : null}
          </>
        ) : null}
        {tool === 'text' ? (
          <Row label={t('textSize')}>
            {(id) => (
              <input
                id={id}
                type="range"
                min={10}
                max={48}
                value={options.textSize}
                onChange={(event) => setOptions({ textSize: Number(event.target.value) })}
                className="accent-[var(--color-accent)]"
              />
            )}
          </Row>
        ) : null}
      </div>
    </PanelSection>
  );
}

export function InspectorPanel() {
  const t = useTranslations('board');
  const ts = useTranslations('strategies');
  const api = useBoardApi();
  const document = useBoard(selectDocument);
  const selection = useBoard((state) => state.selection);
  const readOnly = useBoard((state) => state.readOnly);
  const phaseIndex = useBoard((state) => state.phaseIndex);
  const branchId = useBoard((state) => state.branchId);
  const levels = useBoard((state) => state.levels);
  const level = useBoard((state) => state.level);
  const elements = document.elements.filter((element) => selection.includes(element.id));
  const [element] = elements;
  // État des éléments sélectionnés à la phase affichée.
  const scene = useMemo(
    () =>
      new Map(
        resolveScene(document, phaseIndex, branchId)
          .filter((item) => selection.includes(item.id))
          .map((item) => [item.id, item]),
      ),
    [document, phaseIndex, branchId, selection],
  );

  function apply(next: typeof document, ids?: string[]) {
    api.getState().apply(next, ids);
  }
  function patch(value: ElementPatch) {
    if (!element) return;
    apply(updateElement(document, element.id, value));
  }

  if (elements.length === 0 || !element) {
    return (
      <PanelSection title={t('inspector')}>
        <p className="text-xs text-fg-2">{t('noSelection')}</p>
      </PanelSection>
    );
  }

  const locked = !elements.every((item) => isEditableLayer(document, item.layerId));
  const disabled = readOnly || locked;
  const allHidden = elements.every((item) => scene.get(item.id)?.hidden);
  const changedHere =
    phaseIndex > 0 && elements.some((item) => hasKeyframe(document, phaseIndex, item.id, branchId));
  const otherLevel: MapLevel = level === 'main' ? 'lower' : 'main';
  function moveToLevel() {
    const ids = [...selection];
    const state = api.getState();
    state.apply(setLevelAtPhase(document, phaseIndex, ids, otherLevel, branchId));
    state.setLevel(otherLevel);
    state.select(ids);
  }
  const phaseActions = (
    <div className="grid gap-1.5 border-t border-line pt-2.5">
      {phaseIndex > 0 ? <p className="text-xs text-fg-2">{t('timeline.phaseHint')}</p> : null}
      {allHidden ? (
        <p className="text-xs font-medium text-accent">{t('timeline.hiddenHere')}</p>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant="secondary"
          className="h-auto min-h-8 whitespace-normal py-1.5 text-left"
          disabled={disabled}
          onClick={() =>
            apply(setHiddenAtPhase(document, phaseIndex, selection, !allHidden, branchId))
          }
        >
          {allHidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
          {allHidden ? t('timeline.showFrom') : t('timeline.hideFrom')}
        </Button>
        {changedHere ? (
          <Button
            size="sm"
            variant="ghost"
            className="h-auto min-h-8 whitespace-normal py-1.5 text-left"
            disabled={disabled}
            onClick={() => apply(clearKeyframes(document, phaseIndex, selection, branchId))}
          >
            <RotateCcw aria-hidden />
            {t('timeline.clearKeyframe')}
          </Button>
        ) : null}
        {levels.includes('lower') ? (
          <Button
            size="sm"
            variant="ghost"
            className="h-auto min-h-8 whitespace-normal py-1.5 text-left"
            disabled={disabled}
            onClick={moveToLevel}
          >
            {otherLevel === 'lower' ? (
              <ArrowDownToLine aria-hidden />
            ) : (
              <ArrowUpToLine aria-hidden />
            )}
            {t(`levels.moveTo.${otherLevel}`)}
          </Button>
        ) : null}
      </div>
    </div>
  );
  const arrange = (
    <div className="grid gap-1.5 border-t border-line pt-2.5">
      <span className="text-xs text-fg-2">{t('arrange.label')}</span>
      <div className="flex flex-wrap gap-1" role="group" aria-label={t('arrange.label')}>
        {ALIGN_MODES.map((mode) => {
          const Icon = ALIGN_ICONS[mode];
          return (
            <Button
              key={mode}
              size="icon"
              variant="ghost"
              className="size-8"
              aria-label={t(`arrange.${mode}`)}
              title={t(`arrange.${mode}`)}
              disabled={disabled || elements.length < 2}
              onClick={() => apply(alignElements(document, phaseIndex, selection, mode, branchId))}
            >
              <Icon aria-hidden />
            </Button>
          );
        })}
        {(['x', 'y'] as const).map((axis) => {
          const Icon =
            axis === 'x' ? AlignHorizontalDistributeCenter : AlignVerticalDistributeCenter;
          return (
            <Button
              key={axis}
              size="icon"
              variant="ghost"
              className="size-8"
              aria-label={t(`arrange.distribute-${axis}`)}
              title={t(`arrange.distribute-${axis}`)}
              disabled={disabled || elements.length < 3}
              onClick={() =>
                apply(distributeElements(document, phaseIndex, selection, axis, branchId))
              }
            >
              <Icon aria-hidden />
            </Button>
          );
        })}
      </div>
    </div>
  );
  const actions = (
    <div className="flex flex-wrap gap-1.5 pt-1">
      <Button
        size="sm"
        variant="secondary"
        disabled={disabled || document.elements.length >= DOCUMENT_LIMITS.elements}
        onClick={() => {
          const result = duplicateElements(document, selection);
          apply(result.document, result.ids);
        }}
      >
        <Copy aria-hidden />
        {t('duplicate')}
      </Button>
      <Button
        size="sm"
        variant="danger"
        disabled={disabled}
        onClick={() => apply(removeElements(document, selection), [])}
      >
        <Trash2 aria-hidden />
        {t('delete')}
      </Button>
    </div>
  );

  if (elements.length > 1) {
    return (
      <PanelSection title={t('inspector')}>
        <p className="mb-2 text-sm text-fg">{t('multiSelection', { count: elements.length })}</p>
        <div className="grid gap-2.5">
          {actions}
          {arrange}
          {phaseActions}
        </div>
      </PanelSection>
    );
  }

  return (
    <PanelSection title={`${t('inspector')} · ${t(`elementTypes.${element.type}`)}`}>
      <div className="grid gap-2.5">
        {element.type === 'player' ? (
          <>
            <Row label={ts('sideLabel')}>
              {(id) => (
                <NativeSelect
                  id={id}
                  className="h-8 text-sm"
                  disabled={disabled}
                  value={element.side}
                  onChange={(event) => patch({ side: event.target.value as 'T' | 'CT' })}
                >
                  {SIDES.map((side) => (
                    <option key={side} value={side}>
                      {ts(`sideLong.${side}`)}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Row>
            <Row label={t('label')}>
              {(id) => (
                <CommitInput
                  id={id}
                  value={element.label}
                  maxLength={DOCUMENT_LIMITS.label}
                  disabled={disabled}
                  className="font-mono"
                  onCommit={(label) =>
                    patch({ label: label.trim().slice(0, DOCUMENT_LIMITS.label) })
                  }
                />
              )}
            </Row>
            <Row label={t('rotation')}>
              {(id) => (
                <NativeSelect
                  id={id}
                  className="h-8 text-sm"
                  disabled={disabled}
                  value={(() => {
                    const current = scene.get(element.id);
                    const rotation = current?.type === 'player' ? current.rotation : null;
                    return rotation === null ? 'none' : String(rotation);
                  })()}
                  onChange={(event) =>
                    apply(
                      setRotationAtPhase(
                        document,
                        phaseIndex,
                        element.id,
                        event.target.value === 'none' ? null : Number(event.target.value),
                        branchId,
                      ),
                    )
                  }
                >
                  <option value="none">{t('noRotation')}</option>
                  {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
                    <option key={angle} value={angle}>
                      {angle}°
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Row>
          </>
        ) : null}
        {element.type === 'object' ? (
          <Row label={t('tools.object')}>
            {(id) => (
              <NativeSelect
                id={id}
                className="h-8 text-sm"
                disabled={disabled}
                value={element.kind}
                onChange={(event) =>
                  patch({ kind: event.target.value as (typeof OBJECT_KINDS)[number] })
                }
              >
                {OBJECT_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`objects.${kind}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Row>
        ) : null}
        {element.type === 'grenade' ? (
          <Row label={t('tools.grenade')}>
            {(id) => (
              <NativeSelect
                id={id}
                className="h-8 text-sm"
                disabled={disabled}
                value={element.kind}
                onChange={(event) =>
                  patch({ kind: event.target.value as (typeof GRENADE_KINDS)[number] })
                }
              >
                {GRENADE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`grenades.${kind}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Row>
        ) : null}
        {element.type === 'grenade' && element.lineupId ? (
          <LinkedLineup id={element.lineupId} />
        ) : null}
        {element.type === 'text' ? (
          <Row label={t('tools.text')}>
            {(id) => (
              <CommitInput
                id={id}
                value={element.text}
                maxLength={DOCUMENT_LIMITS.text}
                disabled={disabled}
                onCommit={(text) => text.trim() && patch({ text: text.trim() })}
              />
            )}
          </Row>
        ) : null}
        {element.type === 'path' || element.type === 'text' || element.type === 'zone' ? (
          <div className="grid gap-1.5">
            <span className="text-xs text-fg-2">{t('color')}</span>
            <ColorPicker
              value={element.color}
              disabled={disabled}
              onChange={(color) => patch({ color })}
            />
          </div>
        ) : null}
        {element.type === 'path' ? (
          <>
            <Row label={t('width')}>
              {(id) => (
                <input
                  id={id}
                  type="range"
                  min={1}
                  max={12}
                  disabled={disabled}
                  value={element.width}
                  onChange={(event) => patch({ width: Number(event.target.value) })}
                  className="accent-[var(--color-accent)]"
                />
              )}
            </Row>
            <Toggle
              label={t('dashed')}
              checked={element.dashed}
              disabled={disabled}
              onChange={(dashed) => patch({ dashed })}
            />
            <Toggle
              label={t('arrowHead')}
              checked={element.arrow}
              disabled={disabled}
              onChange={(arrow) => patch({ arrow })}
            />
          </>
        ) : null}
        {element.type === 'text' ? (
          <Row label={t('textSize')}>
            {(id) => (
              <input
                id={id}
                type="range"
                min={10}
                max={48}
                disabled={disabled}
                value={element.size}
                onChange={(event) => patch({ size: Number(event.target.value) })}
                className="accent-[var(--color-accent)]"
              />
            )}
          </Row>
        ) : null}
        {element.type === 'zone' ? (
          <Row label={t('radius')}>
            {(id) => (
              <input
                id={id}
                type="range"
                min={16}
                max={300}
                disabled={disabled}
                value={Math.round(element.radius)}
                onChange={(event) => patch({ radius: Number(event.target.value) })}
                className="accent-[var(--color-accent)]"
              />
            )}
          </Row>
        ) : null}
        <Row label={t('layer')}>
          {(id) => (
            <NativeSelect
              id={id}
              className="h-8 text-sm"
              disabled={disabled}
              value={element.layerId}
              onChange={(event) => patch({ layerId: event.target.value })}
            >
              {[...document.layers].reverse().map((layer) => (
                <option key={layer.id} value={layer.id} disabled={layer.locked}>
                  {layer.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </Row>
        <div className="flex gap-1.5">
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('bringFront')}
            title={t('bringFront')}
            disabled={disabled}
            onClick={() => apply(reorderElement(document, element.id, 'front'))}
          >
            <BringToFront aria-hidden />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('sendBack')}
            title={t('sendBack')}
            disabled={disabled}
            onClick={() => apply(reorderElement(document, element.id, 'back'))}
          >
            <SendToBack aria-hidden />
          </Button>
        </div>
        {actions}
        {phaseActions}
      </div>
    </PanelSection>
  );
}

const ALIGN_ICONS: Record<AlignMode, typeof AlignStartVertical> = {
  left: AlignStartVertical,
  'center-x': AlignCenterVertical,
  right: AlignEndVertical,
  top: AlignStartHorizontal,
  'center-y': AlignCenterHorizontal,
  bottom: AlignEndHorizontal,
};

/** Durées de transition proposées (ms). */
const PHASE_DURATIONS = [
  0, 500, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10_000, 15_000, 20_000, 30_000,
];

/** Champ multiligne validé à la sortie (une seule entrée d'historique par saisie). */
function CommitTextarea({
  value,
  maxLength,
  onCommit,
  disabled,
  id,
  placeholder,
}: {
  value: string;
  maxLength: number;
  onCommit: (value: string) => void;
  disabled?: boolean;
  id?: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [source, setSource] = useState(value);
  if (source !== value) {
    setSource(value);
    setDraft(value);
  }
  return (
    <Textarea
      id={id}
      value={draft}
      maxLength={maxLength}
      disabled={disabled}
      placeholder={placeholder}
      rows={3}
      className="min-h-20 text-sm"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setDraft(value);
          (event.target as HTMLTextAreaElement).blur();
        }
      }}
    />
  );
}

export function PhasePanel() {
  const t = useTranslations('board.timeline');
  const format = useFormatter();
  const api = useBoardApi();
  const document = useBoard(selectDocument);
  const phaseIndex = useBoard((state) => state.phaseIndex);
  const readOnly = useBoard((state) => state.readOnly);
  const track = useTrack();
  const phase = track.phases[phaseIndex];
  const notesId = useId();
  if (!phase) return null;
  // Position dans sa propre liste (ligne principale ou variante).
  const shared = track.branch !== null && phaseIndex < track.shared;
  const ownIndex = track.branch && !shared ? phaseIndex - track.shared : phaseIndex;
  const ownCount = track.branch && !shared ? track.branch.phases.length : document.phases.length;
  const origin = isBranchOrigin(document, phase.id);
  const durations = PHASE_DURATIONS.includes(phase.duration)
    ? PHASE_DURATIONS
    : [...PHASE_DURATIONS, phase.duration].sort((a, b) => a - b);

  function apply(next: typeof document, index = phaseIndex) {
    const state = api.getState();
    state.apply(next);
    if (index !== state.phaseIndex) state.setPhase(index);
  }

  return (
    <PanelSection title={`${t('phase')} ${phaseIndex + 1} · ${phase.name}`}>
      <div className="grid gap-2.5">
        {shared ? <p className="text-xs text-fg-2">{t('sharedPhase')}</p> : null}
        <Row label={t('name')}>
          {(id) => (
            <CommitInput
              id={id}
              value={phase.name}
              maxLength={DOCUMENT_LIMITS.phaseName}
              disabled={readOnly}
              onCommit={(name) => {
                const value = name.replace(/\s+/g, ' ').trim();
                if (value) apply(updatePhase(document, phase.id, { name: value }));
              }}
            />
          )}
        </Row>
        <Row label={t('duration')}>
          {(id) => (
            <NativeSelect
              id={id}
              className="h-8 text-sm"
              disabled={readOnly || phaseIndex === 0}
              value={String(phase.duration)}
              onChange={(event) =>
                apply(updatePhase(document, phase.id, { duration: Number(event.target.value) }))
              }
            >
              {durations.map((duration) => (
                <option key={duration} value={duration}>
                  {t('seconds', {
                    value: format.number(duration / 1000, { maximumFractionDigits: 1 }),
                  })}
                </option>
              ))}
            </NativeSelect>
          )}
        </Row>
        <p className="-mt-1 text-xs text-fg-2">
          {phaseIndex === 0 ? t('durationFirst') : t('durationHint')}
        </p>
        <div className="grid gap-1.5">
          <Label htmlFor={notesId} className="text-xs text-fg-2">
            {t('notes')}
          </Label>
          <CommitTextarea
            id={notesId}
            value={phase.notes}
            maxLength={DOCUMENT_LIMITS.phaseNotes}
            disabled={readOnly}
            placeholder={readOnly ? undefined : t('notesPlaceholder')}
            onCommit={(notes) => apply(updatePhase(document, phase.id, { notes: notes.trim() }))}
          />
        </div>
        {!readOnly ? (
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('moveLeft')}
              title={t('moveLeft')}
              disabled={ownIndex === 0}
              onClick={() => apply(movePhase(document, phase.id, 'left'), phaseIndex - 1)}
            >
              <ChevronLeft aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('moveRight')}
              title={t('moveRight')}
              disabled={ownIndex >= ownCount - 1}
              onClick={() => apply(movePhase(document, phase.id, 'right'), phaseIndex + 1)}
            >
              <ChevronRight aria-hidden />
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={ownCount <= 1 || origin}
              title={origin ? t('originLocked') : undefined}
              onClick={() => apply(removePhase(document, phase.id), Math.max(0, phaseIndex - 1))}
            >
              <Trash2 aria-hidden />
              {t('delete')}
            </Button>
          </div>
        ) : null}
        {origin && !readOnly ? <p className="text-xs text-fg-2">{t('originLocked')}</p> : null}
      </div>
    </PanelSection>
  );
}

/** Variante affichée : nom, phase de départ, suppression. */
export function BranchPanel() {
  const t = useTranslations('board.branches');
  const api = useBoardApi();
  const document = useBoard(selectDocument);
  const readOnly = useBoard((state) => state.readOnly);
  const track = useTrack();
  const [confirm, setConfirm] = useState(false);
  const branch = track.branch;
  if (!branch) return null;
  const origin = document.phases[track.shared - 1];

  return (
    <PanelSection title={`${t('title')} · ${branch.name}`}>
      <div className="grid gap-2.5">
        <p className="flex items-center gap-1.5 text-xs text-fg-2">
          <GitBranch aria-hidden className="size-3.5" />
          {t('from', { phase: `${track.shared} · ${origin?.name ?? ''}` })}
        </p>
        <Row label={t('name')}>
          {(id) => (
            <CommitInput
              id={id}
              value={branch.name}
              maxLength={DOCUMENT_LIMITS.phaseName}
              disabled={readOnly}
              onCommit={(name) => {
                const value = name.replace(/\s+/g, ' ').trim();
                if (value) api.getState().apply(renameBranch(document, branch.id, value));
              }}
            />
          )}
        </Row>
        {!readOnly ? (
          <div className="flex flex-wrap gap-1.5">
            {confirm ? (
              <>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    const state = api.getState();
                    state.apply(removeBranch(document, branch.id));
                    state.setBranch(null);
                    setConfirm(false);
                  }}
                >
                  <Trash2 aria-hidden />
                  {t('confirmDelete')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                  {t('cancel')}
                </Button>
              </>
            ) : (
              <Button size="sm" variant="danger" onClick={() => setConfirm(true)}>
                <Trash2 aria-hidden />
                {t('delete')}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </PanelSection>
  );
}

export function LayersPanel() {
  const t = useTranslations('board');
  const api = useBoardApi();
  const document = useBoard(selectDocument);
  const activeLayerId = useBoard((state) => state.activeLayerId);
  const readOnly = useBoard((state) => state.readOnly);
  const setActiveLayer = useBoard((state) => state.setActiveLayer);
  const apply = (next: typeof document) => api.getState().apply(next);
  const ordered = [...document.layers].reverse();

  return (
    <PanelSection
      title={t('layers')}
      actions={
        readOnly ? null : (
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label={t('addLayer')}
            title={t('addLayer')}
            disabled={document.layers.length >= DOCUMENT_LIMITS.layers}
            onClick={() =>
              apply(addLayer(document, t('newLayerName', { n: document.layers.length + 1 })))
            }
          >
            <Plus aria-hidden />
          </Button>
        )
      }
    >
      <ul className="grid gap-1" aria-label={t('layers')}>
        {ordered.map((layer, index) => {
          const count = document.elements.filter((element) => element.layerId === layer.id).length;
          const active = layer.id === activeLayerId;
          return (
            <li
              key={layer.id}
              className={cn(
                'flex items-center gap-1 rounded-sm border px-1.5 py-1',
                active ? 'border-accent/60 bg-accent/5' : 'border-line bg-bg',
              )}
            >
              <input
                type="radio"
                name="active-layer"
                className="size-3.5 accent-[var(--color-accent)]"
                checked={active}
                aria-label={`${t('activeLayer')} : ${layer.name}`}
                onChange={() => setActiveLayer(layer.id)}
              />
              <CommitInput
                value={layer.name}
                maxLength={40}
                disabled={readOnly}
                className="h-7 min-w-0 flex-1 border-transparent bg-transparent px-1"
                onCommit={(name) =>
                  name.trim() && apply(updateLayer(document, layer.id, { name: name.trim() }))
                }
              />
              <span className="w-6 text-right font-mono text-[0.6875rem] text-fg-3">{count}</span>
              <LayerButton
                label={layer.visible ? t('layerHide') : t('layerShow')}
                onClick={() => apply(updateLayer(document, layer.id, { visible: !layer.visible }))}
                disabled={readOnly}
              >
                {layer.visible ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
              </LayerButton>
              <LayerButton
                label={layer.locked ? t('layerUnlock') : t('layerLock')}
                onClick={() => apply(updateLayer(document, layer.id, { locked: !layer.locked }))}
                disabled={readOnly}
              >
                {layer.locked ? <Lock aria-hidden /> : <LockOpen aria-hidden />}
              </LayerButton>
              <LayerButton
                label={t('layerUp')}
                onClick={() => apply(moveLayer(document, layer.id, 'up'))}
                disabled={readOnly || index === 0}
              >
                <ChevronUp aria-hidden />
              </LayerButton>
              <LayerButton
                label={t('layerDown')}
                onClick={() => apply(moveLayer(document, layer.id, 'down'))}
                disabled={readOnly || index === ordered.length - 1}
              >
                <ChevronDown aria-hidden />
              </LayerButton>
              <LayerButton
                label={t('layerDelete')}
                onClick={() => apply(removeLayer(document, layer.id))}
                disabled={readOnly || document.layers.length <= 1}
              >
                <Trash2 aria-hidden />
              </LayerButton>
            </li>
          );
        })}
      </ul>
    </PanelSection>
  );
}

function LayerButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-6 shrink-0 place-items-center rounded-sm text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-30 [&_svg]:size-3.5"
    >
      {children}
    </button>
  );
}

/** Liste textuelle : alternative accessible au canvas (sélection au clavier). */
export function ElementsPanel() {
  const t = useTranslations('board');
  const ts = useTranslations('strategies');
  const document = useBoard(selectDocument);
  const selection = useBoard((state) => state.selection);
  const select = useBoard((state) => state.select);
  const toggleSelection = useBoard((state) => state.toggleSelection);

  function describe(element: BoardElement): string {
    switch (element.type) {
      case 'player':
        return `${ts(`side.${element.side}`)} ${element.label}`.trim();
      case 'object':
        return t(`objects.${element.kind}`);
      case 'grenade':
        return t(`grenades.${element.kind}`);
      case 'text':
        return `« ${element.text} »`;
      case 'path':
        return element.arrow ? t('tools.arrow') : t('tools.draw');
      case 'zone':
        return t('tools.zone');
    }
  }

  return (
    <PanelSection
      title={`${t('elements')} (${document.elements.length}/${DOCUMENT_LIMITS.elements})`}
    >
      {document.elements.length === 0 ? (
        <p className="text-xs text-fg-2">{t('elementsEmpty')}</p>
      ) : (
        <ul className="grid max-h-64 gap-0.5 overflow-y-auto pr-1">
          {[...document.elements].reverse().map((element) => {
            const selected = selection.includes(element.id);
            const layer = document.layers.find((item) => item.id === element.layerId);
            return (
              <li key={element.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={(event) =>
                    event.shiftKey ? toggleSelection(element.id) : select([element.id])
                  }
                  className={cn(
                    'flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-xs focus-visible:outline-2 focus-visible:outline-accent',
                    selected ? 'bg-accent/10 text-fg' : 'text-fg-2 hover:bg-raised hover:text-fg',
                  )}
                >
                  <span className="w-20 shrink-0 font-display text-[0.6875rem] font-bold uppercase tracking-wider text-fg-3">
                    {t(`elementTypes.${element.type}`)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{describe(element)}</span>
                  <span className="max-w-20 truncate text-[0.6875rem] text-fg-3">
                    {layer?.name}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </PanelSection>
  );
}

/** Grenade issue de l'Utility Lab : lineup liée, ou indisponible (supprimée, hors espace). */
function LinkedLineup({ id }: { id: string }) {
  const t = useTranslations('board.lineups');
  const { lineup, loading } = useLinkedLineup(id);
  return (
    <div className="grid gap-1 rounded-md border border-line bg-bg px-2.5 py-2 text-xs">
      <span className="text-fg-3">{t('linked')}</span>
      {loading ? (
        <span className="text-fg-2">…</span>
      ) : lineup ? (
        <Link
          href={`/utility/${lineup.id}`}
          target="_blank"
          className="truncate font-medium text-accent hover:underline"
        >
          {lineup.title}
        </Link>
      ) : (
        <span className="text-fg-2">{t('unavailable')}</span>
      )}
    </div>
  );
}
