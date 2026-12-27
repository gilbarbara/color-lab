import { CopyIcon } from '@phosphor-icons/react';

import useScrollToColor from '~/hooks/useScrollToColor';
import { trackEvent } from '~/utils/analytics';
import { copyToClipboard } from '~/utils/clipboard';

import Button from '~/components/Button';
import ColorBox from '~/components/ColorBox';
import DraftTag from '~/components/DraftTag';
import Tooltip from '~/components/Tooltip';
import DraftActions from '~/containers/ColorDraft/Actions';
import ColorInfo from '~/containers/ColorInfo';
import ContrastGrid from '~/containers/ContrastGrid';

import type { ColorEntry, EffectiveScaleOptions, ScaleSteps } from '~/types';

interface DraftBarProps {
  draftEntry: ColorEntry;
  options: EffectiveScaleOptions;
  original: ColorEntry;
  steps: ScaleSteps;
}

export default function DraftBar(props: DraftBarProps) {
  const { draftEntry, options, original, steps } = props;
  const scrollToColor = useScrollToColor();

  return (
    <div className="flex flex-wrap items-center justify-between gap-2" data-testid="DraftBar">
      <div className="flex flex-wrap items-center gap-2">
        <ColorBox
          aria-label={`Select ${draftEntry.name}`}
          color={draftEntry.value}
          onClick={() => {
            trackEvent('scale:select');
            scrollToColor(draftEntry.id);
          }}
          size="sm"
        />
        <DraftTag />
        <Tooltip content="Copy OKLCH code">
          <Button
            aria-label={`Copy OKLCH code for ${draftEntry.name}`}
            isIconOnly
            onPress={() => {
              copyToClipboard(draftEntry.value);
              trackEvent('scale:copy');
            }}
            size="sm"
            variant="light"
          >
            <CopyIcon className="text-lg text-foreground-500" />
          </Button>
        </Tooltip>
        <DraftActions original={original} source="scale" />
      </div>
      <div className="flex items-center gap-2">
        <ColorInfo colorEntry={draftEntry} options={options} steps={steps} />
        <ContrastGrid colorEntry={draftEntry} steps={steps} />
      </div>
    </div>
  );
}
