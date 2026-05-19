import { useState, useEffect } from 'react';

export const useApiKey = () => {
  const [hasKey, setHasKey] = useState(false);

  useEffect(() => {
    if (window.aistudio?.hasSelectedApiKey) {
      window.aistudio.hasSelectedApiKey().then(setHasKey);
    }
  }, []);

  const selectKey = async () => {
    if (window.aistudio?.openSelectKey) {
      await window.aistudio.openSelectKey();
      // Assume success due to potential race conditions
      setHasKey(true);
    }
  };

  return { hasKey, selectKey };
};
