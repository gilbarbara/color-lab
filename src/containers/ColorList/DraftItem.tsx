import { useMemo } from 'react';

import { getDraftEntry } from '~/utils/generator';

import type { ColorDraft, ColorEntry } from '~/types';

import ColorItem from './ColorItem';

interface DraftItemProps {
  draft: ColorDraft;
  index: number;
  original: ColorEntry;
  saturationOverride: boolean;
}

export default function DraftItem(props: DraftItemProps) {
  const { draft, index, original, saturationOverride } = props;
  // Stable entry, so ColorItem's memo holds while other colors are edited.
  const colorEntry = useMemo(() => getDraftEntry(original, draft), [draft, original]);

  return (
    <ColorItem
      colorEntry={colorEntry}
      index={index}
      isOnlyColor={false}
      original={original}
      saturationOverride={saturationOverride}
    />
  );
}
