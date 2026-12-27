import type { ColorEntry, EffectiveScaleOptions, ScaleSteps } from '~/types';

export interface ColorChartsProps {
  colorEntry: ColorEntry;
  /** Names the chart when two are shown together (a color and its draft). */
  label?: string;
  /** Controls the tab, so paired charts switch together. Uncontrolled when omitted. */
  onTabChange?: (tab: string) => void;
  options: EffectiveScaleOptions;
  steps: ScaleSteps;
  tab?: string;
}

export interface ScaleChartComponentProps {
  className?: string;
  colorEntry: ColorEntry;
  options: EffectiveScaleOptions;
  steps: ScaleSteps;
}
