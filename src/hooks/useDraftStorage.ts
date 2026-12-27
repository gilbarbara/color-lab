import { useEffect } from 'react';

import { useGeneratorStoreApi } from '~/hooks/useGeneratorStore';
import { loadDrafts, saveDrafts } from '~/utils/draft-storage';

/**
 * Carries drafts across a reload or a visit to another page. They are saved on the way out
 * rather than on every edit, so a slider drag never touches storage. Call once in Generator,
 * after useUrlSync, so the store already holds the palette the saved drafts are matched to.
 */
export default function useDraftStorage() {
  const generatorStoreApi = useGeneratorStoreApi();

  useEffect(() => {
    const save = () => {
      const state = generatorStoreApi.getState();

      saveDrafts(state, state.drafts);
    };

    // A background tab can be unloaded without a pagehide, so hiding it is the last safe moment.
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        save();
      }
    };

    const state = generatorStoreApi.getState();

    if (!Object.keys(state.drafts).length) {
      const drafts = loadDrafts(state);

      if (Object.keys(drafts).length) {
        generatorStoreApi.setState({ drafts });
      }
    }

    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      save();
    };
  }, [generatorStoreApi]);
}
