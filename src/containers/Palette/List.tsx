import useGenerator from '~/hooks/useGenerator';
import useGroupFilteredColors from '~/hooks/useGroupFilteredColors';
import { getEffectiveOptions } from '~/utils/generator';

import Scale from './Scale';

export default function PaletteList() {
  const { drafts, globalOptions } = useGenerator('drafts', 'globalOptions');
  const colors = useGroupFilteredColors();

  return (
    <div className="flex flex-col items-start gap-8">
      {colors.map(colorEntry => {
        const options = getEffectiveOptions(colorEntry, globalOptions);

        const draft = drafts[colorEntry.id];

        return (
          <Scale
            key={colorEntry.id}
            colorEntry={colorEntry}
            draft={draft}
            draftOptions={draft && getEffectiveOptions(draft, globalOptions)}
            options={options}
          />
        );
      })}
    </div>
  );
}
