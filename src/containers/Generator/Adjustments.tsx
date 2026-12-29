import { memo } from 'react';
import { Divider } from '@heroui/react';
import { SlidersHorizontalIcon } from '@phosphor-icons/react';

import useApp from '~/hooks/useApp';
import useGenerator from '~/hooks/useGenerator';
import { trackEvent } from '~/utils/analytics';

import Badge from '~/components/Badge';
import Button from '~/components/Button';
import CollapsePanel from '~/components/CollapsePanel';
import ColorPresets from '~/components/ColorPresets';
import ScaleAdjustments from '~/components/ScaleAdjustments';

function Adjustments() {
  const { showAdjustmentsPanel, toggleAdjustmentsPanel } = useApp(
    'showAdjustmentsPanel',
    'toggleAdjustmentsPanel',
  );
  const {
    defaultOptions,
    globalOptions,
    hasCustomCurves,
    resetAdjustments,
    seedColor,
    updateGlobalOptions,
  } = useGenerator(
    'defaultOptions',
    'globalOptions',
    'hasCustomCurves',
    'resetAdjustments',
    'seedColor',
    'updateGlobalOptions',
  );

  const handleToggle = () => {
    if (!showAdjustmentsPanel) {
      trackEvent('app:advanced_options');
    }

    toggleAdjustmentsPanel();
  };

  const handleClickReset = () => {
    resetAdjustments();
    trackEvent('options:reset_advanced');
  };

  return (
    <div>
      <div className="flex items-center justify-between px-4 py-2 text-sm/3">
        <Button
          aria-expanded={showAdjustmentsPanel}
          className="text-foreground-600"
          onPress={handleToggle}
          size="menu"
          startContent={
            <Badge content="" isInvisible={!hasCustomCurves}>
              <SlidersHorizontalIcon className="text-lg" />
            </Badge>
          }
          variant={showAdjustmentsPanel ? 'solid' : 'flat'}
        >
          Adjustments
        </Button>

        <ColorPresets />
      </div>
      <CollapsePanel
        data-testid="Adjustments"
        isOpen={showAdjustmentsPanel}
        openClassName="adjustments-open:grid-rows-[1fr] adjustments-open:opacity-100"
      >
        <div className="p-4">
          <ScaleAdjustments
            defaultOptions={defaultOptions}
            disableReset={!hasCustomCurves}
            onReset={handleClickReset}
            onUpdate={updateGlobalOptions}
            options={globalOptions}
            seedColor={seedColor}
          />
        </div>
      </CollapsePanel>

      <Divider />
    </div>
  );
}

export default memo(Adjustments);
