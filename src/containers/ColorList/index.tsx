import { Fragment, memo } from 'react';

import useGenerator from '~/hooks/useGenerator';

import ColorPresets from '~/components/ColorPresets';
import ReorderColors from '~/containers/ReorderColors';

import ColorItem from './ColorItem';
import DraftItem from './DraftItem';

function ColorList() {
  const { colors, drafts, globalOptions } = useGenerator('colors', 'drafts', 'globalOptions');

  return (
    <div className="p-4" data-testid="ColorList">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-xl">Colors</h2>

        <ColorPresets />
      </div>
      <div className="space-y-4 mt-4">
        {colors.map((colorEntry, index) => (
          <Fragment key={colorEntry.id}>
            <ColorItem
              colorEntry={colorEntry}
              index={index}
              isOnlyColor={colors.length === 1}
              saturationOverride={globalOptions.saturationOverride}
            />
            {drafts[colorEntry.id] && (
              <DraftItem
                draft={drafts[colorEntry.id]}
                index={index}
                original={colorEntry}
                saturationOverride={globalOptions.saturationOverride}
              />
            )}
          </Fragment>
        ))}
      </div>
      <ReorderColors />
    </div>
  );
}

export default memo(ColorList);
