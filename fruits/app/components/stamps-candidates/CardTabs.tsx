import type { ReactNode } from "react";
import { Link } from "react-router";
import "./cardTabs.css";

/**
 * Tabs that look like recipe cards in a box: the open card joins the box
 * below it, the others stand a little lower behind it. Each tab is a link
 * (`?tab=`), so the back button and a shared link land on the same card.
 * The row never scrolls: on a narrow screen it wraps. The box grows with
 * its card unless `maxHeight` caps it, and then the box scrolls.
 */
export function CardTabs({
  tabs,
  active,
  label,
  maxHeight,
  children,
}: {
  tabs: { key: string; label: string; to: string }[];
  active: string;
  /** What the tabs are, for a screen reader ("Project"). */
  label: string;
  /** Caps the box's height in px; a longer card scrolls inside it. */
  maxHeight?: number;
  children: ReactNode;
}) {
  return (
    <div className="card-tabs">
      <nav className="card-tabs__row" aria-label={label}>
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            to={tab.to}
            preventScrollReset
            className="card-tabs__tab"
            aria-current={tab.key === active ? "page" : undefined}
            data-tab={tab.key}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      {/* Keyed by the open tab only when capped, so a newly opened card
          starts at its top instead of the last card's scroll position. */}
      <div
        key={maxHeight === undefined ? undefined : active}
        className="card-tabs__box"
        style={maxHeight === undefined ? undefined : { maxHeight, overflowY: "auto" }}
      >
        {children}
      </div>
    </div>
  );
}
