"use client";

import { useEffect, useRef } from "react";
import { Play } from "lucide-react";
import type { StoredAnimation } from "@/lib/types";

type TakeStripProps = {
  animations: StoredAnimation[];
  selectedId: string;
  onSelect: (id: string) => void;
};

export function TakeStrip({ animations, selectedId, onSelect }: TakeStripProps) {
  const activeRef = useRef<HTMLButtonElement>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isFirstRun = !mountedRef.current;
    mountedRef.current = true;

    const centerActive = (behavior: ScrollBehavior) => {
      activeRef.current?.scrollIntoView({ behavior, block: "nearest", inline: "center" });
    };

    // Center instantly on load and resize; glide when the selection changes.
    centerActive(isFirstRun || prefersReduced ? "auto" : "smooth");

    // Keep the active take visible after rotation or window resizing.
    const handleResize = () => centerActive("auto");
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [selectedId, animations.length]);

  return (
    <div className="takes-bar" aria-label="Animation takes">
      <div className="takes-label">
        <span className="takes-label-title">Takes</span>
        <span className="takes-label-count">{String(animations.length).padStart(2, "0")}</span>
      </div>
      <div className="takes-scroll">
        {animations.map((animation, index) => {
          const isActive = animation.id === selectedId;
          return (
            <button
              key={animation.id}
              ref={isActive ? activeRef : undefined}
              type="button"
              className={`take-card${isActive ? " is-active" : ""}`}
              onClick={() => onSelect(animation.id)}
              aria-pressed={isActive}
              aria-label={`${isActive ? "Replay" : "Play"} take ${index + 1}: ${animation.title}`}
              title={isActive ? "Replay this take" : `Play "${animation.title}"`}
            >
              <span className="take-index">{String(index + 1).padStart(2, "0")}</span>
              <span className="take-info">
                <span className="take-title">{animation.title}</span>
                <span className="take-mood">{animation.mood}</span>
              </span>
              <span className="take-end" aria-hidden="true">
                {isActive ? (
                  <span className="eq">
                    <i />
                    <i />
                    <i />
                  </span>
                ) : (
                  <Play size={11} fill="currentColor" strokeWidth={0} />
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
