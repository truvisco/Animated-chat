"use client";

import { StageCanvas } from "@/components/StageCanvas";
import { TakeStrip } from "@/components/TakeStrip";
import type { StoredAnimation } from "@/lib/types";

type StagePanelProps = {
  animations: StoredAnimation[];
  selected: StoredAnimation;
  selectedIndex: number;
  playToken: number;
  isComposing: boolean;
  onReplay: () => void;
  onSelect: (id: string) => void;
};

export function StagePanel({
  animations,
  selected,
  selectedIndex,
  playToken,
  isComposing,
  onReplay,
  onSelect,
}: StagePanelProps) {
  return (
    <section className="stage-panel" aria-label="Live animation stage">
      <div className="stage-wrap">
        <StageCanvas
          key={selected.id}
          animation={selected}
          takeNumber={selectedIndex + 1}
          playToken={playToken}
          isComposing={isComposing}
          onReplay={onReplay}
        />
      </div>
      <TakeStrip animations={animations} selectedId={selected.id} onSelect={onSelect} />
    </section>
  );
}
