import { memo, useMemo, useState } from 'react';
import { CopyIcon } from '@phosphor-icons/react';
import { scale } from 'colorizr';

import useGenerator from '~/hooks/useGenerator';
import useScrollToColor from '~/hooks/useScrollToColor';
import { trackEvent } from '~/utils/analytics';
import { copyToClipboard } from '~/utils/clipboard';
import { getDraftEntry } from '~/utils/generator';

import Button from '~/components/Button';
import Collapse from '~/components/Collapse';
import ColorBox from '~/components/ColorBox';
import DraftTag from '~/components/DraftTag';
import Tooltip from '~/components/Tooltip';
import ColorCharts from '~/containers/ColorCharts';
import ColorChartsButton from '~/containers/ColorCharts/Button';
import DraftButton from '~/containers/ColorDraft/Button';
import ColorGroupMenu from '~/containers/ColorGroupMenu';
import ColorInfo from '~/containers/ColorInfo';
import ContrastGrid from '~/containers/ContrastGrid';
import ExportScale from '~/containers/ExportScale';
import PreviewButton from '~/containers/Preview/Button';

import type { ColorDraft, ColorEntry, EffectiveScaleOptions, ScaleOptions } from '~/types';

import DraftBar from './DraftBar';
import Swatches from './Swatches';

interface ScaleProps {
  colorEntry: ColorEntry;
  draft?: ColorDraft;
  draftOptions?: EffectiveScaleOptions;
  options: EffectiveScaleOptions;
}

// `colorEntry` and `draft` keep their reference across store updates that don't touch them
// (see `updateColor`), so only the edited color re-renders. The options are rebuilt every
// render from globalOptions, so compare them by value across their flat keys.
function arePropsEqual(previous: ScaleProps, next: ScaleProps): boolean {
  return (
    previous.colorEntry === next.colorEntry &&
    previous.draft === next.draft &&
    isSameOptions(previous.options, next.options) &&
    isSameOptions(previous.draftOptions, next.draftOptions)
  );
}

function isSameOptions(previous?: ScaleOptions, next?: ScaleOptions): boolean {
  if (!previous || !next) {
    return previous === next;
  }

  const previousKeys = Object.keys(previous) as Array<keyof ScaleOptions>;

  return (
    previousKeys.length === Object.keys(next).length &&
    previousKeys.every(key => previous[key] === next[key])
  );
}

function Scale(props: ScaleProps) {
  const { colorEntry, draft, draftOptions, options } = props;
  const scrollToColor = useScrollToColor();
  const { chartColorIds } = useGenerator('chartColorIds');
  const showGraphs = chartColorIds.has(colorEntry.id);
  const [chartTab, setChartTab] = useState('chroma');

  const steps = useMemo(() => scale(colorEntry.value, options), [colorEntry.value, options]);

  const pair = useMemo(
    () =>
      draft && draftOptions
        ? {
            entry: getDraftEntry(colorEntry, draft),
            options: draftOptions,
            steps: scale(draft.value, draftOptions),
          }
        : null,
    [colorEntry, draft, draftOptions],
  );

  const handleClickCopy = () => {
    copyToClipboard(colorEntry.value);
    trackEvent('scale:copy');
  };

  return (
    <div
      aria-label={`${colorEntry.name} scale`}
      className="w-full flex flex-col gap-4"
      data-testid="Scale"
      role="group"
    >
      <div className="flex flex-col @2xl:flex-row @2xl:items-center @2xl:justify-between gap-1">
        <div className="flex items-center gap-2 overflow-x-auto">
          <ColorBox
            aria-label={`Select ${colorEntry.name}`}
            color={colorEntry.value}
            onClick={() => {
              trackEvent('scale:select');
              scrollToColor(colorEntry.id);
            }}
            size="sm"
          />
          <h3 className="font-semibold text-lg leading-none whitespace-nowrap">
            {colorEntry.name}
          </h3>
          <Tooltip content="Copy OKLCH code">
            <Button
              aria-label={`Copy OKLCH code for ${colorEntry.name}`}
              isIconOnly
              onPress={handleClickCopy}
              size="sm"
              variant="light"
            >
              <CopyIcon className="text-lg text-foreground-500" />
            </Button>
          </Tooltip>
          <ColorGroupMenu
            className={colorEntry.group ? 'text-foreground' : 'text-foreground-500'}
            colorEntry={colorEntry}
            source="scale"
            variant="solid"
          />
          <DraftButton colorEntry={colorEntry} hasDraft={!!pair} />
        </div>
        <div className="flex items-center gap-2">
          <PreviewButton colorEntry={colorEntry} source="scale" />
          <ColorChartsButton colorEntry={colorEntry} />
          <ColorInfo colorEntry={colorEntry} options={options} steps={steps} />
          <ContrastGrid colorEntry={colorEntry} steps={steps} />
          <ExportScale name={colorEntry.name} steps={steps} />
        </div>
      </div>
      {pair ? (
        <>
          {/* Swatches stack vertically below @xl, so the pair sits side by side there: either way
              each step stays next to its counterpart. */}
          <div className="w-full flex @xl:flex-col gap-1">
            <div className="flex-1 min-w-0">
              <p className="@xl:hidden h-6 mb-2 text-small font-medium">Original</p>
              {/* Opens away from the draft, so the tooltip doesn't cover the step it's compared to. */}
              <Swatches
                lock={options.lock}
                name={colorEntry.name}
                steps={steps}
                tooltipPlacement="top"
              />
            </div>
            <div className="flex-1 min-w-0">
              <div className="@xl:hidden h-6 mb-2 flex items-center">
                <DraftTag />
              </div>
              <Swatches lock={pair.options.lock} name={pair.entry.name} steps={pair.steps} />
            </div>
          </div>
          <DraftBar
            draftEntry={pair.entry}
            options={pair.options}
            original={colorEntry}
            steps={pair.steps}
          />
        </>
      ) : (
        <Swatches lock={options.lock} name={colorEntry.name} steps={steps} />
      )}
      <Collapse isOpen={showGraphs}>
        <div className="flex flex-col @3xl:flex-row gap-2">
          <div className="flex-1 min-w-0">
            <ColorCharts
              colorEntry={colorEntry}
              label={pair ? 'Original' : undefined}
              onTabChange={setChartTab}
              options={options}
              steps={steps}
              tab={chartTab}
            />
          </div>
          {pair && (
            <div className="flex-1 min-w-0">
              <ColorCharts
                colorEntry={pair.entry}
                label="Draft"
                onTabChange={setChartTab}
                options={pair.options}
                steps={pair.steps}
                tab={chartTab}
              />
            </div>
          )}
        </div>
      </Collapse>
    </div>
  );
}

export default memo(Scale, arePropsEqual);
