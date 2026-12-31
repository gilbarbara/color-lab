import { memo, type SyntheticEvent, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useSetState } from '@gilbarbara/hooks';
import { cn, Popover, PopoverContent, PopoverTrigger, useDisclosure } from '@heroui/react';
import { LockIcon, LockOpenIcon, TrashIcon } from '@phosphor-icons/react';
import * as Sentry from '@sentry/nextjs';
import { ChannelSliders, type ColorMode, ColorPicker } from '@transience/color-picker';

import useApp from '~/hooks/useApp';
import useGenerator from '~/hooks/useGenerator';
import { useGeneratorStoreApi } from '~/hooks/useGeneratorStore';
import useRafCallback from '~/hooks/useRafCallback';
import { trackEvent } from '~/utils/analytics';
import { getChromaAsPercentage, getRandomColor, toOklch } from '~/utils/color';
import { normalizeColorName } from '~/utils/export';
import { findNameConflict } from '~/utils/generator';

import Button from '~/components/Button';
import Collapse from '~/components/Collapse';
import ColorBox from '~/components/ColorBox';
import ColorInput from '~/components/ColorInput';
import ConfirmTooltip from '~/components/ConfirmTooltip';
import DraftTag from '~/components/DraftTag';
import EditableInput from '~/components/EditableInput';
import Tooltip from '~/components/Tooltip';
import TooltipClickable from '~/components/TooltipClickable';

import type { ColorEntry } from '~/types';

import ColorActions from './ColorActions';

const saturationTooltip = (
  <>
    <p className="mb-1">Saturation is controlled globally.</p>
    <p>
      Turn off <b>Apply saturation to all colors</b> to edit.
    </p>
  </>
);

interface ColorItemProps {
  colorEntry: ColorEntry;
  index: number;
  isOnlyColor: boolean;
  /** Set when this card edits a draft: the color it was copied from. */
  original?: ColorEntry;
  saturationOverride: boolean;
}

interface ColorItemState {
  mode: ColorMode;
}

function ColorItem(props: ColorItemProps) {
  const { colorEntry, index, isOnlyColor, original, saturationOverride } = props;
  const { activeColorId, removeColor, setActiveColor, updateColor } = useGenerator(
    'activeColorId',
    'removeColor',
    'setActiveColor',
    'updateColor',
  );
  // Read the base saturation lazily (only when Random is clicked) instead of subscribing to
  // it. It derives from the seed (colors[0].value), so subscribing would re-render every
  // ColorItem on any base-color edit — the exact churn this component is trying to avoid.
  const storeApi = useGeneratorStoreApi();
  const { decrementCollapseAnimation, incrementCollapseAnimation, requestColorScroll } = useApp(
    'decrementCollapseAnimation',
    'incrementCollapseAnimation',
    'requestColorScroll',
  );
  const [{ mode }, setState] = useSetState<ColorItemState>({
    mode: 'oklch',
  });
  const { isOpen, onClose, onOpenChange } = useDisclosure();
  const isAnimatingRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(
    () => () => {
      if (isAnimatingRef.current) {
        isAnimatingRef.current = false;
        decrementCollapseAnimation();
      }
    },
    [decrementCollapseAnimation],
  );

  const isLocked = !!colorEntry.isLocked;

  // An agent or Back can lock the color while its picker is open. Without this, it would reopen
  // on unlock.
  useEffect(() => {
    if (isLocked) {
      onClose();
    }
  }, [isLocked, onClose]);

  const handleCollapseStart = () => {
    if (!isAnimatingRef.current) {
      isAnimatingRef.current = true;
      incrementCollapseAnimation();
    }
  };

  const handleCollapseComplete = () => {
    if (isAnimatingRef.current) {
      isAnimatingRef.current = false;
      decrementCollapseAnimation();
    }
  };

  const color = colorEntry.value;

  const handleChangeColor = useRafCallback((value: string) => {
    let branded;

    try {
      branded = toOklch(value);
    } catch (error_) {
      Sentry.captureException(error_, {
        tags: { source: 'ColorItem', call: 'handleChangeColor' },
        extra: { value },
      });

      return;
    }

    updateColor(colorEntry.id, { value: branded });
  });

  // Fires once per settled edit: onChangeEnd for the picker/sliders (their onChange
  // streams per-frame), and the validity-gated onChange for the text input. The random
  // button calls handleChangeColor directly, so it stays 'color:randomize' only.
  const trackColorEdit = (source: 'picker' | 'sliders' | 'input') =>
    trackEvent('color:edit', { source, mode });

  const handleInputChange = (value: string) => {
    trackColorEdit('input');
    handleChangeColor(value);
  };

  const handleCommitName = (value: string) => {
    const name = value.trim();

    updateColor(colorEntry.id, { name });
    trackEvent('color:rename', { name });
  };

  const validateName = (value: string) => {
    // The URL can't hold an unnamed color: it would be gone on reload.
    if (!value.trim()) {
      return "Name can't be empty";
    }

    // A palette from an older URL can already have repeated names. Recasing one adds no conflict.
    if (normalizeColorName(value) === normalizeColorName(colorEntry.name)) {
      return undefined;
    }

    const conflict = findNameConflict(value, storeApi.getState().colors, colorEntry.id);

    return conflict && `"${conflict.name}" is already taken`;
  };

  const handleClickMode = (value: ColorMode) => {
    if (value === mode) {
      return;
    }

    trackEvent('color:mode', { value });
    setState({ mode: value });
  };

  const handleClickRandom = () => {
    trackEvent('color:randomize');
    const seed = storeApi.getState().colors[0]?.value;
    const randomColor = getRandomColor(seed ? getChromaAsPercentage(seed) : undefined);

    handleChangeColor(randomColor);
  };

  const handleClickLock = () => {
    trackEvent('color:protect', { enabled: !isLocked });
    updateColor(colorEntry.id, { isLocked: isLocked ? undefined : true });
  };

  // The trigger still fires while locked. Ignored here, or the picker would open on unlock.
  const handleOpenChange = () => {
    if (!isLocked) {
      onOpenChange();
    }
  };

  const handleCaptureInactive = (event: SyntheticEvent) => {
    if (isActive) {
      return;
    }

    // Copying doesn't edit the color, so it works without activating the card.
    if (event.target instanceof Element && event.target.closest('[data-allow-inactive]')) {
      return;
    }

    event.stopPropagation();
    event.preventDefault();
    setActiveColor(colorEntry.id);
  };

  const isActive = activeColorId === colorEntry.id;

  return (
    <div
      aria-current={isActive}
      aria-label={`${colorEntry.name} settings`}
      className={cn('flex flex-col bg-default-50 p-4 rounded-xl', {
        'bg-default-100': isActive,
      })}
      data-testid="ColorItem"
      id={colorEntry.id}
      onClickCapture={handleCaptureInactive}
      onPointerDownCapture={handleCaptureInactive}
      role="group"
    >
      <div className="flex items-start gap-2">
        <Popover
          backdrop="transparent"
          classNames={{
            content: 'bg-white dark:bg-black',
            trigger: 'aria-expanded:opacity-100 aria-expanded:scale-[1]',
          }}
          isOpen={isOpen && !isLocked}
          onOpenChange={handleOpenChange}
          placement="bottom-start"
          shouldCloseOnInteractOutside={element =>
            !element.closest('[data-color-picker-portal]') && !triggerRef.current?.contains(element)
          }
          showArrow
        >
          <PopoverTrigger>
            <ColorBox
              ref={triggerRef}
              aria-disabled={isLocked || undefined}
              aria-label={`Color picker for ${colorEntry.name}`}
              color={color}
              onClick={
                isLocked
                  ? undefined
                  : () => {
                      if (isOpen) {
                        return;
                      }

                      trackEvent('color:picker');
                    }
              }
              size="lg"
            />
          </PopoverTrigger>
          <PopoverContent className="p-0">
            <ColorPicker
              classNames={{ root: 'w-xs' }}
              color={color}
              defaultMode={mode}
              onChange={handleChangeColor}
              onChangeEnd={() => trackColorEdit('picker')}
              showColorInput={false}
              showGlobalHue
              showModeSelector={false}
              showSliders={false}
              showSwatch={false}
            />
          </PopoverContent>
        </Popover>
        <div className="w-full space-y-2">
          <div className={cn('flex items-center gap-1', { 'min-h-6': original })}>
            {original ? (
              <>
                <span className="truncate px-1 text-base font-semibold text-foreground-800">
                  {original.name}
                </span>
                <DraftTag />
              </>
            ) : (
              <>
                <EditableInput
                  aria-label="Color name"
                  classNames={{
                    innerWrapper: 'pb-0',
                    inputWrapper: ' h-6 min-h-6',
                    input: 'text-base font-semibold text-foreground-800',
                  }}
                  disableAnimation
                  name={`color-name-${index}`}
                  onCommit={handleCommitName}
                  size="sm"
                  validate={validateName}
                  value={colorEntry.name}
                  variant="underlined"
                />
                <Tooltip content={isLocked ? 'Unlock color' : 'Lock color'}>
                  <Button
                    aria-label={`Lock ${colorEntry.name}`}
                    aria-pressed={isLocked}
                    className={isLocked ? 'bg-default-400' : undefined}
                    isDisabled={!isActive}
                    isIconOnly
                    onPress={handleClickLock}
                    size="xs"
                    variant={isLocked ? 'solid' : 'light'}
                  >
                    {isLocked ? (
                      <LockIcon className="text-base" />
                    ) : (
                      <LockOpenIcon className="text-base" />
                    )}
                  </Button>
                </Tooltip>
                <ConfirmTooltip
                  confirmMessage="Click again to remove"
                  isDisabled={isOnlyColor || !isActive || isLocked}
                  onConfirm={() => {
                    trackEvent('color:remove');

                    let nextActiveId: string | null = null;

                    flushSync(() => {
                      nextActiveId = removeColor(colorEntry.id);
                    });

                    if (nextActiveId) requestColorScroll(nextActiveId);
                  }}
                >
                  <Button
                    aria-label={`Remove ${colorEntry.name} color`}
                    isDisabled={isOnlyColor || !isActive || isLocked}
                    isIconOnly
                    size="xs"
                    variant="light"
                  >
                    <TrashIcon className="text-base" />
                  </Button>
                </ConfirmTooltip>
              </>
            )}
          </div>

          <ColorInput
            color={color}
            isReadOnly={isLocked}
            mode={mode}
            name={colorEntry.name}
            onChange={handleInputChange}
          />
        </div>
      </div>

      <Collapse
        duration={0.4}
        ease="circInOut"
        isOpen={isActive}
        onAnimationComplete={handleCollapseComplete}
        onAnimationStart={handleCollapseStart}
      >
        <div className="flex flex-col mt-3 gap-2">
          <ChannelSliders
            channels={{
              s: {
                disabled: saturationOverride || isLocked,
              },
              c: {
                disabled: saturationOverride || isLocked,
              },
              l: { disabled: isLocked },
              h: { disabled: isLocked },
              r: { disabled: isLocked },
              g: { disabled: isLocked },
              b: { disabled: isLocked },
            }}
            color={color}
            labels={{
              hslSliders: {
                s: {
                  label: (
                    <TooltipClickable
                      aria-label="Saturation Override"
                      classNames={{ base: '-ml-3' }}
                      content={saturationTooltip}
                      isDisabled={!saturationOverride}
                    >
                      S
                    </TooltipClickable>
                  ),
                },
              },
              oklchSliders: {
                c: {
                  label: (
                    <TooltipClickable
                      aria-label="Saturation Override"
                      classNames={{ base: '-ml-3' }}
                      content={saturationTooltip}
                      isDisabled={!saturationOverride}
                    >
                      C
                    </TooltipClickable>
                  ),
                },
              },
            }}
            mode={mode}
            onChange={handleChangeColor}
            onChangeEnd={() => trackColorEdit('sliders')}
          />
          <ColorActions
            colorEntry={colorEntry}
            mode={mode}
            onClickMode={handleClickMode}
            onClickRandom={handleClickRandom}
            original={original}
          />
        </div>
      </Collapse>
    </div>
  );
}

export default memo(ColorItem);
