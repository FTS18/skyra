/*
 * From Uiverse.io by Ashon-G - https://uiverse.io/Ashon-G/mean-mayfly-77
 * MIT License, Copyright (c) Ashon-G (Vashon Gonzales)
 */
import "./enterMayflyButton.css";

export interface EnterMayflyButtonProps {
  readonly label?: string;
  readonly onClick: () => void;
}

const CIRCLES = [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1] as const;

export function EnterMayflyButton({ label = "enter", onClick }: EnterMayflyButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="skyra-mayfly-btn focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
    >
      <div className="skyra-mayfly-wrapper">
        <span className="skyra-mayfly-label">{label}</span>
        {CIRCLES.map((num) => (
          <div
            key={num}
            aria-hidden="true"
            className={`skyra-mayfly-circle skyra-mayfly-circle-${String(num)}`}
          />
        ))}
      </div>
    </button>
  );
}
