import { type CSSProperties, memo, type ReactNode } from 'react';
import { addToast, cn } from '@heroui/react';
import { LockSimpleIcon } from '@phosphor-icons/react';
import { convertCSS, readableColor } from 'colorizr';

import useApp from '~/hooks/useApp';
import { trackEvent } from '~/utils/analytics';
import { formatOklch } from '~/utils/color';

import Tooltip, { type TooltipProps } from '~/components/Tooltip';

interface SwatchProps {
  className?: string;
  color: string;
  /** Click-to-copy + button semantics. Disable for presentational swatches (e.g. docs). */
  interactive?: boolean;
  lock?: number;
  name?: string;
  step: string;
  stepClassName?: string;
  tooltipPlacement?: NonNullable<TooltipProps['placement']>;
}

function Swatch(props: SwatchProps) {
  const {
    className,
    color,
    interactive = true,
    lock,
    name,
    step,
    stepClassName,
    tooltipPlacement = 'bottom',
  } = props;
  // Store gamut drives clipboard text and tooltip content (post-mount user
  // preference). The painted background uses CSS vars instead — see below.
  const { gamut } = useApp('gamut');

  const oklch = formatOklch(color);
  const hex = convertCSS(color, 'hex');
  const displayColor = gamut === 'srgb' ? hex : oklch;

  const handleClick = () => {
    trackEvent('scale:copy_swatch');
    navigator.clipboard
      .writeText(displayColor)
      .then(() => {
        addToast({
          description: `${displayColor} copied`,
          color: 'foreground',
          variant: 'solid',
          timeout: 2500,
        });
      })
      .catch(() => {
        addToast({
          description: `Failed to copy ${displayColor} to your clipboard`,
          color: 'danger',
          timeout: 2500,
        });
      });
  };

  // The lock icon has no accessible text, so the state only reaches AT via the label.
  const isLocked = parseInt(step, 10) === lock;

  let icon: ReactNode;

  if (isLocked) {
    icon = (
      <span className="mb-auto @xl:mt-2 @xl:order-1">
        <LockSimpleIcon className="text-base" weight="bold" />
      </span>
    );
  }

  const sharedClassName = cn(
    'relative flex-1 min-w-9 @xl:h-22',
    'flex flex-row @xl:flex-col items-center justify-between @xl:justify-end gap-2',
    'px-2 py-4 rounded-lg text-center',
    interactive && 'cursor-pointer',
    'bg-(--gamut-bg-oklch) gamut-srgb:bg-(--gamut-bg-hex)',
    className,
  );

  const style = {
    '--gamut-bg-oklch': oklch,
    '--gamut-bg-hex': hex,
    color: readableColor(color, 'apca'),
  } as CSSProperties;

  const content = (
    <>
      <span className={cn('text-base/4 @xl:order-2', stepClassName)}>{step}</span>
      {icon}
    </>
  );

  return (
    <Tooltip content={displayColor} placement={tooltipPlacement} size="lg">
      {interactive ? (
        <button
          aria-label={`Copy ${name ? `${name} ${step}` : step}${isLocked ? ', locked' : ''}`}
          className={sharedClassName}
          onClick={handleClick}
          style={style}
          type="button"
        >
          {content}
        </button>
      ) : (
        <div className={sharedClassName} style={style}>
          {content}
        </div>
      )}
    </Tooltip>
  );
}

export default memo(Swatch);
