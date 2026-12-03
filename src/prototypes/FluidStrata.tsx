import { useState } from 'react';
import { ApertureStage } from '../ui/ApertureStage.tsx';
import { COPY } from '../ui/copy.ts';
import './fluidStrata.css';

export function FluidStrata() {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <ApertureStage
      variant="strata"
      collapsed={collapsed}
      onCondenseAll={() => setCollapsed(true)}
      onUnfold={() => setCollapsed(false)}
      decor={() => (
        <button
          type="button"
          className="depth-breath"
          data-collapsed={collapsed ? '' : undefined}
          aria-label={collapsed ? COPY.unfold : COPY.collapse}
          title={collapsed ? COPY.unfold : COPY.collapse}
          onClick={() => setCollapsed((c) => !c)}
        />
      )}
    />
  );
}
