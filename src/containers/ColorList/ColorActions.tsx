import { useToggle } from '@gilbarbara/hooks';
import {
  Divider,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownSection,
  DropdownTrigger,
} from '@heroui/react';
import { ArrowsClockwiseIcon, CaretDownIcon, SlidersHorizontalIcon } from '@phosphor-icons/react';
import { type ColorMode } from '@transience/color-picker';

import useApp from '~/hooks/useApp';
import useGenerator from '~/hooks/useGenerator';
import { trackEvent } from '~/utils/analytics';
import { getEffectiveOptions } from '~/utils/generator';

import Badge from '~/components/Badge';
import Button from '~/components/Button';
import Collapse from '~/components/Collapse';
import ScaleAdjustments from '~/components/ScaleAdjustments';
import Tooltip from '~/components/Tooltip';
import DraftActions from '~/containers/ColorDraft/Actions';
import ColorGroupMenu from '~/containers/ColorGroupMenu';
import PreviewButton from '~/containers/Preview/Button';

import type { ColorEntry, GlobalScaleOptions } from '~/types';

interface ColorActionsProps {
  colorEntry: ColorEntry;
  mode: ColorMode;
  onClickMode: (value: ColorMode) => void;
  onClickRandom: () => void;
  original?: ColorEntry;
}

export default function ColorActions(props: ColorActionsProps) {
  const { colorEntry, mode, onClickMode, onClickRandom, original } = props;
  const { clearColorOverrides, globalOptions, setColorOverride } = useGenerator(
    'clearColorOverrides',
    'globalOptions',
    'setColorOverride',
  );
  const { toggleBottomBar } = useApp('toggleBottomBar');
  const [isExpanded, { toggle }] = useToggle(false);
  const { isLocked } = colorEntry;
  const showAdjustments = isExpanded && !isLocked;

  const handleClickOptions = () => {
    toggle();
    trackEvent('color:options');
  };

  const handleResetOptions = () => {
    clearColorOverrides(colorEntry.id);
    trackEvent('color:reset');
  };

  const handleUpdateOptions = (updates: Partial<GlobalScaleOptions>) => {
    setColorOverride(colorEntry.id, updates);
  };

  const handleModeAction = (key: string | number) => {
    onClickMode(key as ColorMode);
  };

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1">
          <Tooltip content="Adjustments">
            <Button
              aria-expanded={showAdjustments}
              aria-label={`Adjust ${colorEntry.name}`}
              isDisabled={isLocked}
              isIconOnly
              onPress={handleClickOptions}
              size="sm"
              variant={showAdjustments ? 'solid' : 'light'}
            >
              <Badge content="" isInvisible={!colorEntry.overrides}>
                <SlidersHorizontalIcon className="text-base" />
              </Badge>
            </Button>
          </Tooltip>
          {!original && (
            <PreviewButton
              colorEntry={colorEntry}
              onPreview={() => toggleBottomBar(false)}
              placement="bottom-start"
              source="color"
              variant="light"
            />
          )}
          <Tooltip content="Random color" placement="bottom">
            <Button
              aria-label={`Random color for ${colorEntry.name}`}
              isDisabled={isLocked}
              isIconOnly
              onPress={onClickRandom}
              size="sm"
              variant="light"
            >
              <ArrowsClockwiseIcon className="text-base" />
            </Button>
          </Tooltip>
          {!original && <ColorGroupMenu colorEntry={colorEntry} source="color" />}
        </div>
        <Dropdown>
          <Tooltip content="Color mode" placement="bottom">
            <div className="max-w-fit">
              <DropdownTrigger>
                <Button
                  aria-label={`Color mode for ${colorEntry.name}: ${mode.toUpperCase()}`}
                  endContent={<CaretDownIcon />}
                  size="menu"
                  variant="flat"
                >
                  {mode.toUpperCase()}
                </Button>
              </DropdownTrigger>
            </div>
          </Tooltip>
          <DropdownMenu
            aria-label="Color modes"
            onAction={handleModeAction}
            selectedKeys={[mode]}
            selectionMode="single"
            variant="flat"
          >
            <DropdownSection classNames={{ base: 'mb-0' }} title="COLOR MODE">
              <DropdownItem key="oklch">OKLCH</DropdownItem>
              <DropdownItem key="hsl">HSL</DropdownItem>
              <DropdownItem key="rgb">RGB</DropdownItem>
            </DropdownSection>
          </DropdownMenu>
        </Dropdown>
      </div>
      <Collapse isOpen={showAdjustments}>
        <Divider className="my-4" />
        <ScaleAdjustments
          defaultOptions={globalOptions}
          disableReset={!colorEntry.overrides}
          headingSize="md"
          onReset={handleResetOptions}
          onUpdate={handleUpdateOptions}
          options={{ ...globalOptions, ...getEffectiveOptions(colorEntry, globalOptions) }}
          seedColor={colorEntry.value}
          showLock
          source="color"
        />
      </Collapse>
      {original && (
        <>
          <Divider className="my-4" />
          <DraftActions className="flex-1" original={original} source="color" />
        </>
      )}
    </div>
  );
}
