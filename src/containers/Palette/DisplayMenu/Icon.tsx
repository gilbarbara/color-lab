import { EyeIcon, GridFourIcon, MonitorIcon } from '@phosphor-icons/react';

import useApp from '~/hooks/useApp';

export default function DisplayMenuIcon() {
  const { view } = useApp('view');

  switch (view) {
    case 'grid':
      return <GridFourIcon className="text-xl" weight="bold" />;
    case 'preview':
      return <EyeIcon className="text-xl" weight="bold" />;
    default:
      return <MonitorIcon className="text-xl" weight="bold" />;
  }
}
