import type { TooltipProps } from '~/components/Tooltip';

import type { ScaleSteps } from '~/types';

import Swatch from './Swatch';

interface SwatchesProps {
  lock?: number;
  name: string;
  steps: ScaleSteps;
  tooltipPlacement?: NonNullable<TooltipProps['placement']>;
}

export default function Swatches(props: SwatchesProps) {
  const { lock, name, steps, tooltipPlacement } = props;

  return (
    <div className="w-full flex flex-col @xl:flex-row flex-wrap gap-1 overflow-x-auto">
      {Object.entries(steps).map(([step, color]) => (
        <Swatch
          key={step}
          color={color}
          lock={lock}
          name={name}
          step={step}
          tooltipPlacement={tooltipPlacement}
        />
      ))}
    </div>
  );
}
