// app/routes/maker_.stamps.tsx
// Stamps design-system guide, take two — lives under /maker (Admin/Super
// only, same gate as the rest of the Maker section) as a clean-slate
// rebuild of the classic guide (`/styles`, styles.tsx). Built entirely
// with `stamps` primitives (sprinkles/textSize/tokens/CenterContent/
// DrawerContent/Stack/Cluster/Grid/…), no Tailwind — see AGENTS.md's "UI
// conventions" section for why. Every category has now been migrated
// here (`/styles` is no longer linked from this page) — `/styles` itself
// hasn't been deleted yet in case anything still deep-links to it, but
// this page is the one to keep updated going forward.
//
// Also doubles as the live reference for the two `AppLayout` content-area
// types: this whole page is a `DrawerContent` (see `#layout` for the
// other type, `CenterContent`, which the main content column below uses)
// with the category nav living in the drawer instead of a horizontal bar
// up top.
import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import {
  Link,
  data,
  redirect,
  useRouteError,
  useSearchParams,
  isRouteErrorResponse,
} from "react-router";
import { getUser } from "../modules/auth/auth.server";
import { AppLayout } from "../components/AppLayout";
import { CardTabs } from "../components/stamps-candidates/CardTabs";
import { PinnedCard, PinnedCardWall } from "../components/stamps-candidates/PinnedCard";
import { Pack } from "../components/stamps-candidates/Pack";
import { Envelope } from "../components/stamps-candidates/Envelope";
import { OpenSheet } from "../components/stamps-candidates/OpenSheet";
import { PaperPile } from "../components/stamps-candidates/PaperPile";
import { SlopeGauge } from "../components/stamps-candidates/SlopeGauge";
import { useSchemePref } from "../hooks/useSchemePref";
import { Surface } from "stamps/Surface";
import { surfaceBorderOnly } from "stamps/surface.css";
import { Badge } from "stamps/Badge";
import type { BadgeVariants } from "stamps/badge.css";
import { ErrorPanel } from "stamps/ErrorPanel";
import { CenterContent } from "stamps/CenterContent";
import { DrawerContent } from "stamps/DrawerContent";
import { Chip } from "stamps/Chip";
import { Input } from "stamps/Input";
import { Checkbox } from "stamps/Checkbox";
import { CopyField } from "stamps/CopyField";
import { InputButtonFlow } from "stamps/InputButtonFlow";
import { CircleButton, RemoveIcon } from "stamps/CircleButton";
import { TimeAgo } from "stamps/TimeAgo";
import { ChipPicker } from "../components/stamps-candidates/ChipPicker";
import { HamburgerNeqIcon } from "stamps/HamburgerNeqIcon";
import { SidebarToggleIcon } from "stamps/SidebarToggleIcon";
import { ExpandIcon } from "stamps/ExpandIcon";
import { LetterIcon } from "stamps/LetterIcon";
import { LayoutFlipIcon } from "stamps/LayoutFlipIcon";
import { ActionBar, ActionBarGroup, ActionBarButton } from "stamps/ActionBar";
import { PageRail } from "stamps/PageRail";
import { Modal } from "stamps/Modal";
import { MoreMenu, MoreIcon } from "stamps/MoreMenu";
import { StatusStrip } from "stamps/StatusStrip";
import { SearchCollection } from "stamps/SearchCollection";
import { SearchField } from "stamps/SearchField";
import { Disclosure, DisclosureCaret } from "stamps/Disclosure";
import * as ledgerParts from "stamps/ledgerParts.css";
import { Ledger, LedgerRow, LedgerShare, LedgerReach, LedgerUnder } from "stamps/Ledger";
import { ink, margin as marginText, pen, paidInk } from "stamps/ink.css";
import { Switch } from "stamps/Switch";
import { Select } from "stamps/Select";
import { Stack } from "stamps/Stack";
import { Cluster } from "stamps/Cluster";
import { Grid } from "stamps/Grid";
import { FileDirectiveLayout, PlayGlyph } from "../components/OxRenderer";
import { FileTypePdfIcon, FileTypeDocIcon, FileTypeDocxIcon, FileTypeTxtIcon, FileTypeZipIcon, FileSmileIcon } from "../components/FileKindIcon";
import { useScrollSpy } from "stamps/useScrollSpy";
import { link, linkOff } from "stamps/link.css";
import { navLink } from "stamps/navLink.css";
import { toggleButton } from "stamps/drawerContent.css";
import { button, type ButtonVariants } from "stamps/button.css";
import { textSize, textTone, truncate } from "stamps/typography.css";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { withRequestPerf } from "robustness-core/data/requestPerf.server";
import { navFor } from "../data/nav.server";

async function requireMakerAccess(request: Request) {
  const user = await getUser(request);
  if (!user) throw redirect("/login");
  if (user.role !== "Admin" && user.role !== "Super") {
    throw data("Forbidden", { status: 403 });
  }
  return user;
}

export const meta: MetaFunction = () => [{ title: "O.No · M.Stamps" }];

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await requireMakerAccess(request);
  const url = new URL(request.url);
  return withRequestPerf(
    { app: "fruits", route: url.pathname, method: request.method, humanId: user._id },
    async () => {
  // The rest of what the nav reads (home tab, Vault, Maker), as every app page.
  const nav = await navFor(user._id);
  return { user, ...nav };
    },
  );
}

export function ErrorBoundary() {
  const error = useRouteError();

  if (isRouteErrorResponse(error) && error.status === 403) {
    return (
      <AppLayout>
        <CenterContent maxWidth={480}>
          <ErrorPanel
            status={403}
            title="Access Denied"
            message="The Stamps guide is only available to Admin and Super accounts."
            action={
              <Link to="/maker" className={`${link} ${textSize.sm}`}>
                ← Back to Maker
              </Link>
            }
          />
        </CenterContent>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <CenterContent maxWidth={480}>
        <ErrorPanel
          title="Something went wrong"
          message={
            isRouteErrorResponse(error)
              ? `${error.status} — ${error.statusText}`
              : error instanceof Error
                ? error.message
                : "An unexpected error occurred."
          }
          action={
            <Link to="/maker" className={`${link} ${textSize.sm}`}>
              ← Back to Maker
            </Link>
          }
        />
      </CenterContent>
    </AppLayout>
  );
}

// ─── Small text helpers ───────────────────────────────────────────────────

const groupLabelClass = `${textSize.xs} ${sprinkles({
  fontWeight: "bold",
  fontFamily: "mono",
  textTransform: "uppercase",
  letterSpacing: "wide",
})}`;

function Code({ children }: { children: ReactNode }) {
  return (
    <code
      className={`${textSize.xs} ${sprinkles({ fontFamily: "mono", px: 1.5, py: 0.5 })}`}
      style={{
        background: semanticColors.surfaceInset,
        color: semanticColors.textBrand,
        borderRadius: "4px",
      }}
    >
      {children}
    </code>
  );
}

function SectionHeading({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div
      className={sprinkles({
        display: "flex",
        flexWrap: "wrap",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 3,
        mb: 6,
        pb: 2,
      })}
      style={{ borderBottom: `1px solid ${semanticColors.surfaceBorder}` }}
    >
      <h2
        className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", fontFamily: "mono" })}`}
        style={{ color: semanticColors.textBrand, margin: 0 }}
      >
        {children}
      </h2>
      {actions}
    </div>
  );
}

function Section({
  id,
  title,
  actions,
  children,
}: {
  id: string;
  title: string;
  /** Rendered on the right side of the heading row, e.g. a view-mode
   * toggle — see `ColorsSection`'s `FormatToggle`. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className={sprinkles({ mb: 16 })}>
      <SectionHeading actions={actions}>{title}</SectionHeading>
      {children}
    </section>
  );
}


// ─── Category nav (lives in the drawer) ──────────────────────────────────────

type NavSection = { id: string; label: string };
type NavCategory = { label: string; sections: NavSection[] };

const NAV: NavCategory[] = [
  {
    label: "Foundations",
    sections: [
      { id: "colors", label: "Colors" },
      { id: "typography", label: "Typography" },
      { id: "spacing", label: "Spacing" },
      { id: "icons", label: "Icons" },
      { id: "dates", label: "Dates & Times" },
    ],
  },
  { label: "Layout", sections: [{ id: "layout", label: "Layouts & Approaches" }] },
  {
    label: "Actions",
    sections: [
      { id: "buttons", label: "Buttons" },
      { id: "links", label: "Links" },
      { id: "copy", label: "Copy Actions" },
    ],
  },
  { label: "Forms", sections: [{ id: "forms", label: "Form Inputs" }] },
  { label: "Feedback", sections: [{ id: "loading", label: "Loading" }] },
  {
    label: "Surfaces",
    sections: [
      { id: "boxes", label: "Boxes & Cards" },
      { id: "badges", label: "Badges & Chips" },
    ],
  },
  {
    label: "Overlays & Menus",
    sections: [
      { id: "overlays", label: "Overlays" },
      { id: "menus", label: "Menus" },
    ],
  },
  { label: "Patterns", sections: [{ id: "collections", label: "Collections" }] },
  { label: "Candidates", sections: [{ id: "candidates", label: "Stamps Candidates" }] },
];

// Stable (module-level, never re-created) so `useScrollSpy` doesn't tear
// down and rebuild its `IntersectionObserver` on every render.
const ALL_SECTION_IDS: string[] = NAV.flatMap((category) => category.sections.map((s) => s.id));

const drawerNavLinkClass = `${textSize.sm} ${sprinkles({ fontFamily: "mono" })}`;

function NavColumn({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Stack gap={1}>
      <div className={groupLabelClass} style={{ color: semanticColors.textSubtle }}>
        {label}
      </div>
      {children}
    </Stack>
  );
}

function CategoryNav({ activeId }: { activeId: string | null }) {
  return (
    <Stack gap={5}>
      {NAV.map((category) => (
        <NavColumn key={category.label} label={category.label}>
          {category.sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className={`${navLink({ context: "drawer", active: section.id === activeId })} ${drawerNavLinkClass}`}
            >
              {section.label}
            </a>
          ))}
        </NavColumn>
      ))}
      <NavColumn label="Related">
        <a href="/maker/stamps/oxmarkdown" className={`${navLink({ context: "drawer" })} ${drawerNavLinkClass}`}>
          OxMarkdown →
        </a>
        <a href="/maker/stamps/scratch" className={`${navLink({ context: "drawer" })} ${drawerNavLinkClass}`}>
          Scratchpad →
        </a>
      </NavColumn>
    </Stack>
  );
}

// ─── Colors ───────────────────────────────────────────────────────────────

type ColorFormat = "hex" | "rgb" | "name";

/** Parses whatever `getComputedStyle(...).backgroundColor` gives back
 * (always `rgb(r, g, b)` or `rgba(r, g, b, a)`, never the original
 * `var(--x)`/hex/hsl the CSS actually specified) into components. */
function parseRgbComponents(input: string): { r: number; g: number; b: number } | null {
  const match = input.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) return null;
  return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]) };
}

function toHex({ r, g, b }: { r: number; g: number; b: number }): string {
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function toRgb({ r, g, b }: { r: number; g: number; b: number }): string {
  return `rgb(${r}, ${g}, ${b})`;
}

/** One color swatch — a big block of the actual color (so it reads as a
 * swatch, not a spec sheet), with the value in whichever `format` is
 * selected shown underneath, small and secondary. Click to copy that
 * value. Hex/rgb aren't knowable statically for a `--color-*` semantic
 * token (it depends on the current color scheme), so they're read off
 * the swatch's own resolved `background-color` after mount instead of
 * being hardcoded — which also means they're automatically correct for
 * whichever scheme is currently active. `scheme` is only a dependency to
 * force that re-read if the OS scheme flips while the page is open. */
function Swatch({ name, format, scheme }: { name: string; format: ColorFormat; scheme: string }) {
  const swatchRef = useRef<HTMLDivElement>(null);
  const [resolved, setResolved] = useState<{ hex: string; rgb: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const el = swatchRef.current;
    if (!el) return;
    const components = parseRgbComponents(getComputedStyle(el).backgroundColor);
    setResolved(components ? { hex: toHex(components), rgb: toRgb(components) } : null);
  }, [name, scheme]);

  const value =
    format === "name" ? name : format === "hex" ? resolved?.hex ?? name : resolved?.rgb ?? name;

  function handleClick() {
    navigator.clipboard?.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    });
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      title={`Click to copy ${value}`}
      aria-label={`Copy ${value}`}
      className={sprinkles({ display: "flex", flexDirection: "column", gap: 2 })}
      style={{ width: "100%", background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer" }}
    >
      <div
        ref={swatchRef}
        style={{
          height: "84px",
          borderRadius: "8px",
          border: "1px solid rgba(0, 0, 0, 0.08)",
          background: `var(${name})`,
        }}
      />
      <code
        className={`${textSize.xs} ${sprinkles({ fontFamily: "mono" })}`}
        style={{ color: copied ? semanticColors.textBrand : semanticColors.textSubtle }}
      >
        {copied ? "Copied!" : value}
      </code>
    </button>
  );
}

function SwatchGroup({
  label,
  names,
  format,
  scheme,
}: {
  label: string;
  names: string[];
  format: ColorFormat;
  scheme: string;
}) {
  return (
    <Stack gap={3}>
      <div className={groupLabelClass} style={{ color: semanticColors.textSubtle }}>
        {label}
      </div>
      <Grid gap={3} minColumnWidth={110}>
        {names.map((name) => (
          <Swatch key={name} name={name} format={format} scheme={scheme} />
        ))}
      </Grid>
    </Stack>
  );
}

function FormatToggle({ format, onChange }: { format: ColorFormat; onChange: (format: ColorFormat) => void }) {
  const options: ColorFormat[] = ["hex", "rgb", "name"];
  return (
    <Cluster gap={2} align="center">
      <span
        className={`${textSize.xs} ${sprinkles({ fontFamily: "mono" })}`}
        style={{ color: semanticColors.textSubtle }}
      >
        Copy as:
      </span>
      {options.map((option) => (
        <Chip key={option} active={format === option} onClick={() => onChange(option)}>
          {option.toUpperCase()}
        </Chip>
      ))}
    </Cluster>
  );
}

const PALETTE_GROUPS: Array<{ label: string; names: string[] }> = [
  { label: "Plum (brand / purple)", names: ["--plum-200", "--plum-300", "--plum-400", "--plum-700"] },
  { label: "Cactus (green)", names: ["--cactus-300", "--cactus-500"] },
  { label: "Clay (red / terracotta)", names: ["--clay-300", "--clay-500"] },
  { label: "Dune (yellow)", names: ["--dune-300", "--dune-500"] },
  { label: "Bloom (pink)", names: ["--bloom-500"] },
  { label: "Moonlight (accent)", names: ["--moonlight-500"] },
  { label: "Surface Day", names: ["--surface-day-100", "--surface-day-300", "--surface-day-500"] },
  { label: "Surface Night", names: ["--surface-night-100", "--surface-night-300", "--surface-night-500"] },
  { label: "Neutral", names: ["--white"] },
];

const ALIAS_GROUPS: Array<{ label: string; names: string[] }> = [
  {
    label: "Brand colors",
    names: [
      "--white",
      "--purple",
      "--purple-light",
      "--pink",
      "--yellow",
      "--yellow-light",
      "--green",
      "--green-light",
      "--red",
      "--red-light",
      "--moon",
    ],
  },
  { label: "Surface (light)", names: ["--farground", "--midground", "--foreground"] },
  { label: "Surface (dark)", names: ["--dark-farground", "--dark-midground", "--dark-foreground"] },
  { label: "Text", names: ["--text-subtle", "--text-subtle-dark"] },
];

const EXTENDED_PALETTE_GROUPS: Array<{ label: string; names: string[] }> = [
  {
    label: "Plum",
    names: ["--plum-100", "--plum-200", "--plum-300", "--plum-400", "--plum-500", "--plum-600", "--plum-700", "--plum-800", "--plum-900"],
  },
  {
    label: "Cactus",
    names: ["--cactus-100", "--cactus-200", "--cactus-300", "--cactus-400", "--cactus-500", "--cactus-600", "--cactus-700", "--cactus-800", "--cactus-900"],
  },
  {
    label: "Clay",
    names: ["--clay-100", "--clay-200", "--clay-300", "--clay-400", "--clay-500", "--clay-600", "--clay-700", "--clay-800", "--clay-900"],
  },
  {
    label: "Dune",
    names: ["--dune-100", "--dune-200", "--dune-300", "--dune-400", "--dune-500", "--dune-600", "--dune-700", "--dune-800", "--dune-900"],
  },
  {
    label: "Bloom",
    names: ["--bloom-100", "--bloom-200", "--bloom-300", "--bloom-400", "--bloom-500", "--bloom-600", "--bloom-700", "--bloom-800", "--bloom-900"],
  },
  {
    label: "Moonlight",
    names: ["--moonlight-100", "--moonlight-200", "--moonlight-300", "--moonlight-400", "--moonlight-500", "--moonlight-600", "--moonlight-700", "--moonlight-800", "--moonlight-900"],
  },
];

const SEMANTIC_GROUPS: Array<{ label: string; names: string[] }> = [
  {
    label: "Text",
    names: ["--color-text-primary", "--color-text-brand", "--color-text-subtle", "--color-text-danger"],
  },
  {
    label: "Surface",
    names: [
      "--color-surface-page",
      "--color-surface-card",
      "--color-surface-inset",
      "--color-surface-border",
    ],
  },
  { label: "Form fields", names: ["--color-field-bg", "--color-field-border", "--color-field-text"] },
  { label: "Navigation", names: ["--color-nav-active-bg"] },
];

function ColorsSection() {
  const [format, setFormat] = useState<ColorFormat>("name");
  const scheme = useSchemePref() ?? "light";

  return (
    <Section
      id="colors"
      title="Colors"
      actions={<FormatToggle format={format} onChange={setFormat} />}
    >
      <Stack gap={8}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          Every color the app uses, defined in <Code>:root</Code> (
          <Code>styles/root.css</Code>) and typed in{" "}
          <Code>stamps/tokens.ts</Code>. Click any swatch to copy its
          value — semantic tokens copy whichever of light/dark is
          currently showing.
        </p>

        <Stack gap={5}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Palette — raw values
          </div>
          {PALETTE_GROUPS.map((group) => (
            <SwatchGroup key={group.label} label={group.label} names={group.names} format={format} scheme={scheme} />
          ))}
        </Stack>

        <Stack gap={5}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Literal aliases
          </div>
          {ALIAS_GROUPS.map((group) => (
            <SwatchGroup key={group.label} label={group.label} names={group.names} format={format} scheme={scheme} />
          ))}
        </Stack>

        <Stack gap={5}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Semantic tokens — flip automatically with dark mode
          </div>
          {SEMANTIC_GROUPS.map((group) => (
            <SwatchGroup key={group.label} label={group.label} names={group.names} format={format} scheme={scheme} />
          ))}
        </Stack>

        <Stack gap={5}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Extended palette (100–900) — not for AI/components to reach for
          </div>
          <p className={textSize.xs} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            A full tint/shade ramp per hue, for a broader palette to pull
            from during development — <em>not</em> the tokens to default
            to (keep using the semantic tokens/aliases above for that).
            Only specific rungs per family are real, designed colors
            (the ones already shown above as aliases or semantic tokens);
            everything else here is generated — linearly interpolated/
            extrapolated in HSL through those real rungs — purely to fill
            out the scale. Safe to ignore unless you're hand-picking a
            one-off shade for something that doesn't have a semantic
            role yet.
          </p>
          {EXTENDED_PALETTE_GROUPS.map((group) => (
            <SwatchGroup key={group.label} label={group.label} names={group.names} format={format} scheme={scheme} />
          ))}
        </Stack>
      </Stack>
    </Section>
  );
}

// ─── Typography ───────────────────────────────────────────────────────────────

type TypeSizeToken = keyof typeof textSize;
type FontWeightToken = "normal" | "medium" | "semibold" | "bold";

const TYPE_SCALE: Array<{ token: TypeSizeToken; spec: string }> = [
  { token: "xs", spec: "0.75rem / 1rem (12px / 16px)" },
  { token: "sm", spec: "0.875rem / 1.25rem (14px / 20px)" },
  { token: "base", spec: "1rem / 1.5rem (16px / 24px)" },
  { token: "lg", spec: "1.125rem / 1.75rem (18px / 28px)" },
  { token: "xl", spec: "1.25rem / 1.75rem (20px / 28px)" },
  { token: "2xl", spec: "1.5rem / 2rem (24px / 32px)" },
  { token: "3xl", spec: "1.875rem / 2.25rem (30px / 36px)" },
  { token: "4xl", spec: "2.25rem / 2.5rem (36px / 40px)" },
  { token: "6xl", spec: "3.75rem / 1 (60px / 60px)" },
];

const FONT_WEIGHTS: Array<{ token: FontWeightToken; value: number }> = [
  { token: "normal", value: 400 },
  { token: "medium", value: 500 },
  { token: "semibold", value: 600 },
  { token: "bold", value: 700 },
];

const FONT_FAMILIES: Array<{ label: string; family?: "mono" | "hand" }> = [
  { label: "sans — OT L22 Variable (body default, no override needed)" },
  { label: "mono", family: "mono" },
  { label: "hand", family: "hand" },
];

/** A label caption under a specimen — same small/secondary/mono treatment
 * as a color swatch's var name, so type specimens read the same way
 * swatches do: the big sample IS the value, the caption just names it. */
function SpecimenCaption({ children }: { children: ReactNode }) {
  return (
    <code
      className={`${textSize.xs} ${sprinkles({ fontFamily: "mono" })}`}
      style={{ color: semanticColors.textSubtle }}
    >
      {children}
    </code>
  );
}

function TypeSpecimen({ token, spec }: { token: TypeSizeToken; spec: string }) {
  return (
    <Surface className={sprinkles({ p: 4 })}>
      <Stack gap={1}>
        <div className={textSize[token]} style={{ color: semanticColors.textPrimary }}>
          The quick brown fox jumps over the lazy dog
        </div>
        <SpecimenCaption>
          textSize.{token} — {spec}
        </SpecimenCaption>
      </Stack>
    </Surface>
  );
}

function WeightSpecimen({ token, value }: { token: FontWeightToken; value: number }) {
  return (
    <Surface className={sprinkles({ p: 4 })}>
      <Stack gap={1}>
        <div
          className={`${textSize.xl} ${sprinkles({ fontWeight: token })}`}
          style={{ color: semanticColors.textPrimary }}
        >
          Aa
        </div>
        <SpecimenCaption>
          {token} ({value})
        </SpecimenCaption>
      </Stack>
    </Surface>
  );
}

function FamilySpecimen({ label, family }: { label: string; family?: "mono" | "hand" }) {
  return (
    <Surface className={sprinkles({ p: 4 })}>
      <Stack gap={1}>
        <div
          className={`${textSize.lg} ${family ? sprinkles({ fontFamily: family }) : ""}`}
          style={{ color: semanticColors.textPrimary }}
        >
          The quick brown fox jumps over the lazy dog
        </div>
        <SpecimenCaption>
          {label}
          {family ? ` — sprinkles({ fontFamily: "${family}" })` : ""}
        </SpecimenCaption>
      </Stack>
    </Surface>
  );
}

function StyleSpecimen({ label, italic }: { label: string; italic?: boolean }) {
  return (
    <Surface className={sprinkles({ p: 4 })}>
      <Stack gap={1}>
        <div
          className={`${textSize.lg} ${italic ? sprinkles({ fontStyle: "italic" }) : ""}`}
          style={{ color: semanticColors.textPrimary }}
        >
          The quick brown fox jumps over the lazy dog
        </div>
        <SpecimenCaption>
          {label}
          {italic ? ' — sprinkles({ fontStyle: "italic" })' : ""}
        </SpecimenCaption>
      </Stack>
    </Surface>
  );
}

function TypographySection() {
  return (
    <Section id="typography" title="Typography">
      <Stack gap={8}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          Font size is <Code>stamps/typography.css</Code>'s <Code>textSize</Code>{" "}
          (pairs font-size + line-height together, so don't set them
          separately) — everything else here is a plain{" "}
          <Code>sprinkles()</Code> call.
        </p>

        <Stack gap={4}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Scale — textSize
          </div>
          <Stack gap={4}>
            {TYPE_SCALE.map(({ token, spec }) => (
              <TypeSpecimen key={token} token={token} spec={spec} />
            ))}
          </Stack>
        </Stack>

        <Stack gap={4}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Weight — sprinkles({"{ fontWeight }"})
          </div>
          <Grid gap={4} minColumnWidth={140}>
            {FONT_WEIGHTS.map(({ token, value }) => (
              <WeightSpecimen key={token} token={token} value={value} />
            ))}
          </Grid>
        </Stack>

        <Stack gap={4}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Family — sprinkles({"{ fontFamily }"})
          </div>
          <Stack gap={4}>
            {FONT_FAMILIES.map((f) => (
              <FamilySpecimen key={f.label} label={f.label} family={f.family} />
            ))}
          </Stack>
        </Stack>

        <Stack gap={4}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Style — sprinkles({"{ fontStyle }"})
          </div>
          <Stack gap={4}>
            <StyleSpecimen label="normal" />
            <StyleSpecimen label="italic" italic />
          </Stack>
          <p className={textSize.xs} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            OT L22 Variable has no real italic — its only variable axis is{" "}
            <Code>wght</Code>, and neither the <Code>head</Code> nor{" "}
            <Code>OS/2</Code> table's italic flags are set. What you see
            above is the browser's synthesized/oblique slant (see{" "}
            <Code>font-synthesis</Code>), not a drawn italic face — a real
            one would need its own <Code>@font-face</Code> file or an{" "}
            <Code>ital</Code>/<Code>slnt</Code> axis, neither of which this
            font has.
          </p>
        </Stack>

        <Stack gap={4}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Utilities
          </div>
          <Surface className={sprinkles({ p: 4 })}>
            <Stack gap={2}>
              <div className={truncate} style={{ maxWidth: "220px", color: semanticColors.textPrimary }}>
                a-long-filename-that-would-otherwise-wrap-or-overflow.md
              </div>
              <SpecimenCaption>truncate — stamps/typography.css</SpecimenCaption>
            </Stack>
          </Surface>
        </Stack>
      </Stack>
    </Section>
  );
}

// ─── Dates & Times ─────────────────────────────────────────────────────────

const MINUTE_MS = 60_000;
const TIME_AGO_DEMO: { label: string; offsetMs: number }[] = [
  { label: "20 seconds", offsetMs: 20_000 },
  { label: "5 minutes", offsetMs: 5 * MINUTE_MS },
  { label: "3 hours", offsetMs: 3 * 60 * MINUTE_MS },
  { label: "1 day", offsetMs: 26 * 60 * MINUTE_MS },
  { label: "4 days", offsetMs: 4 * 24 * 60 * MINUTE_MS },
  { label: "2 weeks", offsetMs: 15 * 24 * 60 * MINUTE_MS },
  { label: "2 months", offsetMs: 62 * 24 * 60 * MINUTE_MS },
  { label: "over 3 months: the date", offsetMs: 120 * 24 * 60 * MINUTE_MS },
];

function DatesSection() {
  return (
    <Section id="dates" title="Dates & Times">
      <Stack gap={8}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          How Nopal says when something happened. One phrase everywhere, so a
          reader learns it once.
        </p>

        <Stack gap={4}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Time ago — TimeAgo
          </div>
          <Surface className={sprinkles({ p: 4 })}>
            <Stack gap={3}>
              <Grid gap={3} minColumnWidth={180}>
                {TIME_AGO_DEMO.map(({ label, offsetMs }) => (
                  <Stack key={label} gap={1}>
                    <span className={textSize.sm} style={{ color: semanticColors.textPrimary }}>
                      <TimeAgo date={Date.now() - offsetMs} />
                    </span>
                    <SpecimenCaption>{label}</SpecimenCaption>
                  </Stack>
                ))}
              </Grid>
              <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "560px", margin: 0 }}>
                <Code>TimeAgo</Code> from <Code>stamps/TimeAgo</Code> — Nopal's
                standard way to say when: time ago in words until it is more
                than three months old, then the date itself ("Sep 2, 2026").
                Hover any of them for the exact moment, <Code>YYYY/MM/DD HH:mm:ss</Code>{" "}
                in the reader's timezone. A <Code>{"<time>"}</Code> element that
                keeps itself current once a minute. The server and the first
                render draw the plain date and the phrase takes over in the
                browser, so there's no hydration mismatch. The pure halves are
                exported too: <Code>timeAgo(date, now)</Code> for the words and{" "}
                <Code>formatTimestamp(date)</Code> for the exact form. Used by a
                letter's send line ("Sent v2 to Nopal → Leadership 3 hours ago").
              </p>
            </Stack>
          </Surface>
        </Stack>
      </Stack>
    </Section>
  );
}

// ─── Spacing ───────────────────────────────────────────────────────────────

const SPACE_SCALE: Array<{ token: string; rem: string; px: number }> = [
  { token: "0", rem: "0", px: 0 },
  { token: "0.5", rem: "0.125rem", px: 2 },
  { token: "1", rem: "0.25rem", px: 4 },
  { token: "1.5", rem: "0.375rem", px: 6 },
  { token: "2", rem: "0.5rem", px: 8 },
  { token: "2.5", rem: "0.625rem", px: 10 },
  { token: "3", rem: "0.75rem", px: 12 },
  { token: "4", rem: "1rem", px: 16 },
  { token: "5", rem: "1.25rem", px: 20 },
  { token: "6", rem: "1.5rem", px: 24 },
  { token: "8", rem: "2rem", px: 32 },
  { token: "9", rem: "2.25rem", px: 36 },
  { token: "10", rem: "2.5rem", px: 40 },
  { token: "12", rem: "3rem", px: 48 },
  { token: "16", rem: "4rem", px: 64 },
  { token: "20", rem: "5rem", px: 80 },
  { token: "24", rem: "6rem", px: 96 },
  { token: "40", rem: "10rem", px: 160 },
];

const SPACE_SHORTHANDS = [
  "p",
  "px",
  "py",
  "pt",
  "pb",
  "pl",
  "pr",
  "m",
  "mx",
  "my",
  "mt",
  "mb",
  "ml",
  "mr",
  "gap",
  "rowGap",
  "columnGap",
];

/** One rung of the scale — a bar whose width IS the actual size (same
 * swatch philosophy as Colors: show the real thing, caption it small).
 * `Math.max(px, 2)` keeps the `0` rung visible as a thin mark instead of
 * disappearing entirely. */
function SpaceRow({ token, rem, px }: { token: string; rem: string; px: number }) {
  return (
    <Cluster gap={4} align="center" wrap={false}>
      <code
        className={`${textSize.sm} ${sprinkles({ fontFamily: "mono", fontWeight: "semibold", flexShrink: 0 })}`}
        style={{ color: semanticColors.textBrand, minWidth: "28px" }}
      >
        {token}
      </code>
      <div
        style={{
          height: "10px",
          width: `${Math.max(px, 2)}px`,
          background: semanticColors.textBrand,
          borderRadius: "2px",
          flexShrink: 0,
        }}
      />
      <SpecimenCaption>
        {rem} ({px}px)
      </SpecimenCaption>
    </Cluster>
  );
}

function SpacingSection() {
  return (
    <Section id="spacing" title="Spacing">
      <Stack gap={8}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          One scale, shared by every padding/margin/gap prop —{" "}
          <Code>sprinkles()</Code> is a TypeScript error for anything off
          it, where a Tailwind class like <Code>p-4.5</Code> would just
          silently render nothing.
        </p>

        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Scale
          </div>
          <Surface className={sprinkles({ p: 5 })}>
            <Stack gap={2}>
              {SPACE_SCALE.map((step) => (
                <SpaceRow key={step.token} {...step} />
              ))}
            </Stack>
          </Surface>
        </Stack>

        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Shorthands — sprinkles({"{ ... }"})
          </div>
          <Cluster gap={2}>
            {SPACE_SHORTHANDS.map((name) => (
              <Code key={name}>{name}</Code>
            ))}
          </Cluster>
        </Stack>
      </Stack>
    </Section>
  );
}

// ─── Icons ──────────────────────────────────────────────────────────────

/** Self-contained — owns its own open/closed state so it can drop into
 * this page without wiring anything up. Mirrors how AppLayout's own
 * mobile nav toggle pairs `HamburgerNeqIcon` with a click handler. */
function HamburgerNeqDemo() {
  const [open, setOpen] = useState(false);
  return (
    <CircleButton
      aria-label={open ? "Collapse" : "Expand"}
      aria-pressed={open}
      active={open}
      onClick={() => setOpen((o) => !o)}
    >
      <HamburgerNeqIcon open={open} />
    </CircleButton>
  );
}

function IconsSection() {
  return (
    <Section id="icons" title="Icons">
      <Stack gap={6}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          A handful of small, purpose-built glyphs — none from an icon
          font/library, each its own tiny component so it can use{" "}
          <Code>currentColor</Code> and animate on its own terms.
        </p>

        <Grid gap={4} minColumnWidth={220} style={{ alignItems: "start" }}>
          <Surface className={sprinkles({ p: 5 })}>
            <Stack gap={3}>
              <HamburgerNeqDemo />
              <LabeledCard label="HamburgerNeqIcon — stamps/HamburgerNeqIcon">
                Morphs into a "≠"-style mark on click — the top/bottom
                lines slide together, the middle rotates into the slash.
                AppLayout's own mobile nav toggle uses this. Click it.
              </LabeledCard>
            </Stack>
          </Surface>

          <Surface className={sprinkles({ p: 5 })}>
            <Stack gap={3}>
              <Cluster gap={3}>
                <div className={toggleButton} aria-hidden="true">
                  <SidebarToggleIcon open={false} />
                </div>
                <div className={toggleButton} aria-hidden="true">
                  <SidebarToggleIcon open />
                </div>
              </Cluster>
              <LabeledCard label="SidebarToggleIcon — stamps/SidebarToggleIcon">
                Two fixed states, not animated — closed (left) and open
                (right). DrawerContent's own mobile open/close toggle uses
                these two (see the drawer on the left of this page).
              </LabeledCard>
            </Stack>
          </Surface>

          <Surface className={sprinkles({ p: 5 })}>
            <Stack gap={3}>
              <CircleButton aria-label="More actions (decorative)">
                <MoreIcon />
              </CircleButton>
              <LabeledCard label="MoreIcon — stamps/MoreMenu">
                An oversized "•••" — MoreMenu's default trigger glyph,
                bigger and bolder than a typed ellipsis character.
              </LabeledCard>
            </Stack>
          </Surface>

          <Surface className={sprinkles({ p: 5 })}>
            <Stack gap={3}>
              <Cluster gap={3}>
                <CircleButton variant="quietRed" size={28} aria-label="Remove (quietRed, decorative)">
                  <RemoveIcon />
                </CircleButton>
                <CircleButton variant="red" size={28} aria-label="Remove (red, decorative)">
                  <RemoveIcon />
                </CircleButton>
              </Cluster>
              <LabeledCard label="RemoveIcon — stamps/CircleButton">
                A plain "×" in <Code>currentColor</Code>. Hover each:{" "}
                <Code>variant="quietRed"</Code> (left) stays subtle until
                it's reached for, then turns red, for a remove that sits in
                a list row (the Org page's Guides);{" "}
                <Code>variant="red"</Code> (right) is red at rest too.
              </LabeledCard>
            </Stack>
          </Surface>

          <Surface className={sprinkles({ p: 5 })}>
            <Stack gap={3}>
              <Cluster gap={3}>
                <div className={toggleButton} aria-hidden="true" style={{ color: semanticColors.textBrand }}>
                  <ExpandIcon />
                </div>
              </Cluster>
              <LabeledCard label="ExpandIcon — stamps/ExpandIcon">
                A fullscreen-toggle glyph — two opposing corner-arrows on a
                diagonal. <Code>currentColor</Code>-based, same convention
                as <Code>SidebarToggleIcon</Code>'s own stroke. Vault's
                website-page split editor uses this for its Expand button
                (rotates 180° when already expanded).
              </LabeledCard>
              <Cluster gap={3} style={{ color: semanticColors.textBrand }}>
                <LetterIcon />
              </Cluster>
              <LabeledCard label="LetterIcon — stamps/LetterIcon">
                A letter, sealed. <Code>currentColor</Code>-based and
                one size. On a camps project's rail it marks a camp that
                has letters.
              </LabeledCard>
            </Stack>
          </Surface>

          <Surface className={sprinkles({ p: 5 })}>
            <Stack gap={3}>
              <Cluster gap={3}>
                <div className={toggleButton} aria-hidden="true">
                  <LayoutFlipIcon mdSide="left" />
                </div>
                <div className={toggleButton} aria-hidden="true">
                  <LayoutFlipIcon mdSide="right" />
                </div>
              </Cluster>
              <LabeledCard label="LayoutFlipIcon — stamps/LayoutFlipIcon">
                Plain CSS boxes, not an SVG — a narrow (fixed-width) box and
                a wide (greedy) box, ordered by <Code>mdSide</Code> to show
                the CURRENT layout rather than a generic swap glyph. Vault's
                split editor's own "Flip Layout" button.
              </LabeledCard>
            </Stack>
          </Surface>
        </Grid>
      </Stack>
    </Section>
  );
}

// ─── Layout & Approaches ──────────────────────────────────────────────────

function LabeledCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Stack gap={2}>
      <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
        {label}
      </div>
      <p className={textSize.sm} style={{ color: semanticColors.textPrimary, margin: 0 }}>
        {children}
      </p>
    </Stack>
  );
}

const CONTENT_AREA_TYPES: Array<{ name: string; source: string; description: ReactNode }> = [
  {
    name: "CenterContent",
    source: "stamps/CenterContent",
    description: (
      <>
        Centers content in a max-width column — the default choice for
        anything read top-to-bottom with no persistent side panel (forms,
        docs, dashboards, detail pages). <Code>maxWidth</Code> defaults to{" "}
        <Code>680</Code> and is adjustable per page, e.g.{" "}
        <Code>{"<CenterContent maxWidth={860}>"}</Code>. Common precedents
        already in use: <Code>420</Code> (single-column cards),{" "}
        <Code>480</Code> (forms/detail panels), <Code>640</Code> (a
        record's own detail page), <Code>860</Code> (wide/dashboard
        content). This page's own main column uses the 680 default.
      </>
    ),
  },
  {
    name: "DrawerContent",
    source: "stamps/DrawerContent",
    description: (
      <>
        Full-width content with a persistent left drawer — for anything
        that needs its own always-visible nav/filter/tree alongside the
        content, like the Vault folder tree (this is meant to be a
        drop-in replacement for Vault's own hand-rolled drawer). Slides
        in/out as an overlay below 860px, with its own backdrop, close
        button, and a mobile-only open toggle labeled with{" "}
        <Code>title</Code> (e.g. <Code>{'<DrawerContent title="Vault">'}</Code>).
        This page uses it — the drawer on the left is{" "}
        <Code>{"<CategoryNav />"}</Code>, titled "Sections".
      </>
    ),
  },
];

const WITHIN_CONTENT_PRIMITIVES: Array<{ name: string; source: string; description: ReactNode }> = [
  {
    name: "Stack",
    source: "stamps/Stack",
    description: (
      <>
        A vertical rhythm — <Code>{"<Stack gap={4}>"}</Code> instead of{" "}
        <Code>{'sprinkles({ display: "flex", flexDirection: "column", gap: 4 })'}</Code>.
      </>
    ),
  },
  {
    name: "Cluster",
    source: "stamps/Cluster",
    description: (
      <>
        A wrapping horizontal row — <Code>{'<Cluster gap={3} align="baseline">'}</Code>, for
        label/value pairs, tag lists, and button groups.
      </>
    ),
  },
  {
    name: "Grid",
    source: "stamps/Grid",
    description: (
      <>
        A real CSS grid — <Code>{"<Grid gap={4} minColumnWidth={260}>"}</Code>, auto-fitting as
        many columns as fit. Used throughout this page for card grids
        (Colors' swatch groups, Icons, the cards right above this one).
      </>
    ),
  },
];

function LayoutSection() {
  return (
    <Section id="layout" title="Layouts & Approaches">
      <Stack gap={8}>
        <Stack gap={4}>
          <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "640px" }}>
            Every page picks exactly one of two content-area types for
            what goes inside <Code>AppLayout</Code>'s shell (the same top
            nav / mobile menu on every route) — this is that choice.
          </p>
          <Grid gap={4} minColumnWidth={260} style={{ alignItems: "start" }}>
            {CONTENT_AREA_TYPES.map((type) => (
              <Surface key={type.name} className={sprinkles({ p: 5 })}>
                <LabeledCard label={`${type.name} — ${type.source}`}>{type.description}</LabeledCard>
              </Surface>
            ))}
          </Grid>
        </Stack>

        <Stack gap={4}>
          <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "640px" }}>
            Within either content area, a few small primitives keep
            composition consistent instead of ad hoc one-off flex/grid
            styles:
          </p>
          <Grid gap={4} minColumnWidth={220} style={{ alignItems: "start" }}>
            {WITHIN_CONTENT_PRIMITIVES.map((primitive) => (
              <Surface key={primitive.name} className={sprinkles({ p: 5 })}>
                <LabeledCard label={`${primitive.name} — ${primitive.source}`}>
                  {primitive.description}
                </LabeledCard>
              </Surface>
            ))}
          </Grid>
        </Stack>

        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "640px" }}>
          More layout <em>types</em> — a settings page, a real dashboard
          grid, … — belong here too as they get identified. This section
          is intentionally just a start.
        </p>
      </Stack>
    </Section>
  );
}

// ─── Buttons ────────────────────────────────────────────────────────────

type ButtonVariant = NonNullable<ButtonVariants>["variant"];

type ButtonExample = {
  variant: ButtonVariant;
  label: string;
  code: string;
  note?: string;
  style?: CSSProperties;
};

const BUTTON_VARIANTS: ButtonExample[] = [
  { variant: "primary", label: "Primary Action", code: 'button({ variant: "primary" })' },
  {
    variant: "purple",
    label: "Purple Button",
    code: 'button({ variant: "purple" })',
    note: "Same as primary, minus the baked-in padding — bring your own.",
    style: { padding: "8px 20px" },
  },
  { variant: "secondary", label: "Secondary Action", code: 'button({ variant: "secondary" })' },
  { variant: "yellow", label: "Soft Action", code: 'button({ variant: "yellow" })' },
  {
    variant: "callout",
    label: "Meet the Guides",
    code: 'button({ variant: "callout" })',
    note: "A single, prominently-featured pill CTA — e.g. the /v2 site header's one featured nav link (WebsiteHeader.tsx).",
  },
  {
    variant: "outline",
    label: "Outline",
    code: 'button({ variant: "outline" })',
    note: "No padding or display baked in at all — bring both.",
    style: { padding: "8px 16px", display: "inline-flex" },
  },
  {
    variant: "quiet",
    label: "Keep them on",
    code: 'button({ variant: "quiet" })',
    note: "The quiet choice beside an action: reads as a link, never competes with the button next to it.",
  },
];

/** A row's action and its quiet alternative, at the size a list or a
 * card wants. The pair every in-page yes-or-no uses (Suggestions, the
 * Maker's people rows, a seed packet). */
function CompactPairSpecimen() {
  return (
    <Stack gap={2} align="flex-start" style={{ maxWidth: "320px" }}>
      <Cluster gap={3} align="center">
        <button type="button" className={button({ variant: "secondary", size: "compact" })}>
          Take it
        </button>
        <button type="button" className={button({ variant: "quiet" })}>
          Pass
        </button>
      </Cluster>
      <SpecimenCaption>{'button({ variant: "secondary", size: "compact" })  +  button({ variant: "quiet" })'}</SpecimenCaption>
      <p className={textSize.xs} style={{ color: semanticColors.textSubtle, margin: 0 }}>
        primary is the page's one big call; secondary at compact is a row's. Any variant with padding takes size: "compact".
      </p>
    </Stack>
  );
}

/** `size: "thin"` next to the same variant at its default padding — only
 * top/bottom shrinks; left/right (and everything else: color, shadow,
 * shape) stays exactly whatever the variant itself set. Built for
 * `callout` specifically (a site header's featured pill CTA, see
 * `webapp/app/components/WebsiteHeader.tsx`), but the size variant itself
 * works on any variant with its own baked-in padding. */
function ThinPairSpecimen() {
  return (
    <Stack gap={2} align="flex-start" style={{ maxWidth: "320px" }}>
      <Cluster gap={3} align="center">
        <a href="#" className={button({ variant: "callout" })} style={{ textDecoration: "none" }}>
          Meet the Guides
        </a>
        <a href="#" className={button({ variant: "callout", size: "thin" })} style={{ textDecoration: "none" }}>
          Meet the Guides
        </a>
      </Cluster>
      <SpecimenCaption>{'button({ variant: "callout" })  vs.  button({ variant: "callout", size: "thin" })'}</SpecimenCaption>
      <p className={textSize.xs} style={{ color: semanticColors.textSubtle, margin: 0 }}>
        A pill CTA sitting inline in a nav bar (next to plain text links) reads too tall at the variant's own default padding — thin brings just the vertical rhythm down to match.
      </p>
    </Stack>
  );
}

/** One button, rendered for real (not a swatch standing in for it) —
 * captioned with the exact `button(...)` call that produced it. */
function ButtonSpecimen({
  variant,
  tint,
  label,
  code,
  note,
  style,
  disabled,
}: ButtonExample & { tint?: "danger"; disabled?: boolean }) {
  return (
    <Stack gap={2} align="flex-start" style={{ maxWidth: "220px" }}>
      <button type="button" className={button({ variant, tint })} style={style} disabled={disabled}>
        {label}
      </button>
      <SpecimenCaption>{code}</SpecimenCaption>
      {note && (
        <p className={textSize.xs} style={{ color: semanticColors.textSubtle, margin: 0 }}>
          {note}
        </p>
      )}
    </Stack>
  );
}

function ButtonsSection() {
  return (
    <Section id="buttons" title="Buttons">
      <Stack gap={8}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>button({"{ variant, tint }"})</Code> from{" "}
          <Code>stamps/button.css</Code> — a raw recipe, not a fixed{" "}
          <Code>{"<Button>"}</Code> component, since call sites apply it to
          a plain <Code>{"<button>"}</Code>, an <Code>{"<a>"}</Code>, or a{" "}
          <Code>{"<Link>"}</Code> today.
        </p>

        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Variants
          </div>
          <Cluster gap={6} align="flex-start">
            {BUTTON_VARIANTS.map((v) => (
              <ButtonSpecimen key={v.variant} {...v} />
            ))}
          </Cluster>
        </Stack>

        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Compact, and the quiet choice beside it
          </div>
          <CompactPairSpecimen />
        </Stack>
        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Thin — shallower vertical padding only
          </div>
          <ThinPairSpecimen />
        </Stack>
        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Danger tint
          </div>
          <Cluster gap={6} align="flex-start">
            <ButtonSpecimen
              variant="secondary"
              tint="danger"
              label="Delete Project"
              code='button({ variant: "secondary", tint: "danger" })'
              note="Only meaningful on secondary today — the only variant the old --btn-color override was ever used on."
            />
          </Cluster>
        </Stack>

        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Disabled
          </div>
          <p className={textSize.xs} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            Baked into the recipe itself now (an <Code>{"&:disabled"}</Code>{" "}
            selector in <Code>button.css.ts</Code>'s <Code>base</Code>) —
            just add the real <Code>disabled</Code> attribute, no extra
            class needed.
          </p>
          <Cluster gap={6} align="flex-start">
            <ButtonSpecimen
              variant="primary"
              label="Disabled Primary"
              code='button({ variant: "primary" })'
              disabled
            />
            <ButtonSpecimen
              variant="secondary"
              label="Disabled Secondary"
              code='button({ variant: "secondary" })'
              disabled
            />
          </Cluster>
        </Stack>

        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Action Bar
          </div>
          <p className={textSize.xs} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            <Code>ActionBar</Code>/<Code>ActionBarGroup</Code>/
            <Code>ActionBarButton</Code> from <Code>stamps/ActionBar</Code> —
            a small toolbar of icon or text buttons, joined into a shared-
            border pill via <Code>ActionBarGroup</Code> (even a standalone
            button is its own one-button group, so every button gets the
            identical border/radius/hover treatment). Built for Vault's
            website-page split editor's own Flip Layout + Expand controls,
            but generic — nothing here is Vault-specific. Click either
            group below.
          </p>
          <ActionBarDemo />
        </Stack>
      </Stack>
    </Section>
  );
}

/** Self-contained — owns its own layout/active state so it can drop into
 * this page without wiring anything up, same idea as `HamburgerNeqDemo`.
 * Mirrors the two REAL `ActionBarGroup` shapes Vault's split editor
 * actually uses: an icon pair (Flip Layout + Expand) and a text pair
 * with one side "active" (its own mobile Preview/Markdown toggle). */
function ActionBarDemo() {
  const [mdSide, setMdSide] = useState<"left" | "right">("left");
  const [expanded, setExpanded] = useState(false);
  const [mobileView, setMobileView] = useState<"preview" | "markdown">("preview");

  return (
    <Cluster gap={6} align="flex-start">
      <ActionBar>
        <ActionBarGroup>
          <ActionBarButton onClick={() => setMdSide((v) => (v === "left" ? "right" : "left"))} aria-label="Flip layout">
            <LayoutFlipIcon mdSide={mdSide} />
          </ActionBarButton>
          <ActionBarButton onClick={() => setExpanded((v) => !v)} aria-label={expanded ? "Exit fullscreen" : "Expand"}>
            <span style={{ display: "inline-flex", transform: expanded ? "rotate(180deg)" : undefined }}>
              <ExpandIcon />
            </span>
          </ActionBarButton>
        </ActionBarGroup>
      </ActionBar>

      <ActionBar>
        <ActionBarGroup>
          <ActionBarButton active={mobileView === "preview"} onClick={() => setMobileView("preview")} aria-label="Show preview">
            Preview
          </ActionBarButton>
          <ActionBarButton active={mobileView === "markdown"} onClick={() => setMobileView("markdown")} aria-label="Show markdown">
            Markdown
          </ActionBarButton>
        </ActionBarGroup>
      </ActionBar>
    </Cluster>
  );
}

// ─── Links ────────────────────────────────────────────────────────

const linkAsButtonStyle: CSSProperties = {
  background: "none",
  border: "none",
  padding: 0,
  font: "inherit",
  cursor: "pointer",
};

function LinksSection() {
  return (
    <Section id="links" title="Links">
      <Stack gap={6}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>link</Code> from <Code>stamps/link.css</Code> — one plain
          class, no variants — applied to an <Code>{"<a>"}</Code>, a{" "}
          <Code>{"<Link>"}</Code>, or a plain <Code>{"<button>"}</Code>{" "}
          styled as an inline "cancel"/"undo" action. For a navigation
          item (the drawer on the left, AppLayout's own top nav) use{" "}
          <Code>navLink</Code> instead — that one carries its own
          active/current-page highlight, which a body-text link never
          needs.
        </p>

        <Surface className={sprinkles({ p: 5 })}>
          <Stack gap={4}>
            <p className={textSize.sm} style={{ color: semanticColors.textPrimary, maxWidth: "420px", margin: 0 }}>
              Reads inline, right in a sentence — here's{" "}
              <a href="#links" className={link}>
                a real link
              </a>{" "}
              sitting inside body text, and here's{" "}
              <button type="button" className={link} style={linkAsButtonStyle}>
                a button styled the same way
              </button>
              . Hover either to see the underline.
            </p>
            <SpecimenCaption>{"<a className={link}> · <button className={link}>"}</SpecimenCaption>
          </Stack>
        </Surface>
      </Stack>
    </Section>
  );
}

// ─── Copy Actions ───────────────────────────────────────────────────────

function CopyActionsSection() {
  return (
    <Section id="copy" title="Copy Actions">
      <Stack gap={6}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>CopyField</Code> from <Code>stamps/CopyField</Code> — a
          read-only field + Copy button, for install commands, API keys,
          and share links. Degrades gracefully: the field is{" "}
          <Code>readOnly</Code> and auto-selects on focus/click, so
          copying by hand still works even if{" "}
          <Code>navigator.clipboard</Code> is unavailable.
        </p>

        <Surface className={sprinkles({ p: 5 })} style={{ maxWidth: "420px" }}>
          <Stack gap={3}>
            <CopyField value="nopal login --device=cli" ariaLabel="Example CLI login command" />
            <SpecimenCaption>{'<CopyField value="..." ariaLabel="..." />'}</SpecimenCaption>
          </Stack>
        </Surface>
      </Stack>
    </Section>
  );
}

// ─── Form Inputs ───────────────────────────────────────────────────

function FormInputsSection() {
  return (
    <Section id="forms" title="Form Inputs">
      <Stack gap={6}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>Input</Code> from <Code>stamps/Input</Code> — label,
          border, radius, and padding all baked in. Covers{" "}
          <Code>text</Code>, <Code>textarea</Code>, <Code>number</Code>,{" "}
          <Code>date</Code>, and <Code>time</Code> — pass <Code>type</Code>.
        </p>

        <Grid gap={4} minColumnWidth={220} style={{ alignItems: "start" }}>
          <Input label="Project name" name="project-name" placeholder="Ocotillo" />
          <Input
            label="Notes"
            name="notes"
            type="textarea"
            placeholder="Anything worth remembering…"
          />
          <Input label="Max guests" name="max-guests" type="number" min={0} max={20} step={1} defaultValue="4" />
          <Input label="Start date" name="start-date" type="date" />
          <Input label="Opens" name="opens-time" type="time" defaultValue="09:00" />
        </Grid>

        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            hideLabel
          </div>
          <p className={textSize.xs} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            Visually hides the label — e.g. for a compact inline-edit row
            that already shows a heading elsewhere — while keeping it in
            the DOM for screen readers.
          </p>
          <div style={{ maxWidth: "260px" }}>
            <Input label="Name" name="hide-label-demo" placeholder="Name" hideLabel />
          </div>
          <SpecimenCaption>{'<Input label="Name" hideLabel />'}</SpecimenCaption>
          <Cluster gap={2} align="center">
            <div style={{ width: "7rem" }}>
              <Input label="Cost" name="small-input-demo" placeholder="41,000" size="small" hideLabel />
            </div>
            <div style={{ width: "7rem" }}>
              <Select label="Based on" hideLabel name="small-input-demo-select" size="small" defaultValue="guess" options={[{ value: "guess", label: "guess" }, { value: "invoice", label: "invoice" }]} />
            </div>
          </Cluster>
          <SpecimenCaption>{'<Input size="small" /> beside <Select size="small" />: a row of small fields, level with each other'}</SpecimenCaption>
        </Stack>

        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            InputButtonFlow
          </div>
          <p className={textSize.xs} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            <Code>InputButtonFlow</Code> from <Code>stamps/InputButtonFlow</Code>:
            a button that becomes the field it asks for. At rest it's a
            compact green button; press it and the same <Code>{"<textarea>"}</Code>{" "}
            element becomes a text field in exactly the button's box, with
            a small green check positioned absolutely just off its right
            edge. As the text outgrows it, the field grows over the page
            (nothing moves): leftward until it's <Code>maxWidth</Code>{" "}
            wide (240px by default) or 8px from the window's left edge,
            whichever comes first, then downward, wrapping. A <Code>fieldLabel</Code>{" "}
            slides up out of the field as it opens, small, green and bold.
            A plain × slides out from behind the check to cancel (red on
            hover), and a half-typed field fades back when you click away.
            Enter or the check calls <Code>onSubmit(value)</Code>; Escape, or
            leaving it empty, folds it back. Return <Code>false</Code> from{" "}
            <Code>onSubmit</Code> to stay open (e.g. the save failed); a
            promise keeps it busy until it settles. For a quick one-field
            create, like New website on the Org page, where a modal would be
            too much.
          </p>
          <InputButtonFlowDemo />
          <p className={textSize.xs} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            <Code>{'variant="secondary"'}</Code>: outlined with no fill, like
            the <Code>outline</Code> button, for a create action beside a more
            important one (New website, next to New letter).
          </p>
          <Cluster gap={2} align="center">
            <InputButtonFlow label="New website" variant="secondary" fieldLabel="Name" placeholder="..." confirmLabel="Create website" onSubmit={() => {}} />
          </Cluster>
          <SpecimenCaption>{'<InputButtonFlow label="New website" fieldLabel="Name" placeholder="..." onSubmit={(name) => create(name)} />'}</SpecimenCaption>
        </Stack>

        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Select
          </div>
          <p className={textSize.xs} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            <Code>Select</Code> from <Code>stamps/Select</Code>: the dropdown,
            a native <Code>select</Code> drawn as the stamp field with its own
            chevron. <Code>normal</Code> sits beside an <Code>Input</Code>;{" "}
            <Code>small</Code> sits in a row of text, like a person's group on
            the Humans page.
          </p>
          <Cluster gap={4} align="flex-end">
            <div style={{ width: "220px" }}>
              <Select
                label="Group"
                name="select-demo"
                placeholder="Pick a group"
                options={["Guide", "Crafter", "Observer", "Client"].map((g) => ({ value: g, label: g }))}
              />
            </div>
            <Select
              label="Group, small"
              hideLabel
              size="small"
              name="select-demo-small"
              defaultValue="Client"
              options={["Guide", "Crafter", "Observer", "Client"].map((g) => ({ value: g, label: g }))}
            />
          </Cluster>
          <SpecimenCaption>{'<Select label="Group" name="group" size="small" options={[...]} />'}</SpecimenCaption>
        </Stack>

        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Checkbox
          </div>
          <p className={textSize.xs} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            <Code>Checkbox</Code> from <Code>stamps/Checkbox</Code>: visually
            matched to OxMarkdown's own task-list checkbox (accent-colored
            border, always-transparent background, an overlay glyph signals
            checked — never a solid fill), so a checkbox looks the same
            whether it's in a Daily Log task list or anywhere else in the
            app. Give it a <Code>label</Code> for a real, standalone field (a
            visually-hidden <Code>{'<input type="checkbox"|"radio">'}</Code>{" "}
            under the hood); omit <Code>label</Code> for a purely
            presentational box with no input and no click handling of its
            own — for showing checked state inside something ELSE that
            already owns the click/keyboard interaction (e.g. the website{" "}
            <Code>::box</Code> directive's own selectable pricing cards,
            each already a <Code>{'role="radio"'}</Code>).
          </p>
          <CheckboxDemo />
          <SpecimenCaption>{'<Checkbox label="Subscribe" checked={checked} onChange={setChecked} />'}</SpecimenCaption>

          <p className={textSize.xs} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            <Code>{'variant="radio"'}</Code> — the same look on a circle
            instead of a square, with a smaller filled dot overlay instead
            of the X, for a MUTUALLY EXCLUSIVE selection — same convention a
            native <Code>{'<input type="radio">'}</Code> already uses.
            OxMarkdown has no radio concept of its own; this extends its
            exact visual language to a shape it doesn't otherwise define.
          </p>
          <RadioDemo />
          <SpecimenCaption>{'<Checkbox variant="radio" label="Light-Guide" checked={...} onChange={...} />'}</SpecimenCaption>
        </Stack>
      </Stack>
    </Section>
  );
}

function InputButtonFlowDemo() {
  const [made, setMade] = useState<string[]>([]);
  return (
    <Stack gap={2}>
      <Cluster gap={2} align="center">
        <InputButtonFlow
          label="New website"
          fieldLabel="Name"
          placeholder="..."
          confirmLabel="Create website"
          onSubmit={async (name) => {
            await new Promise((resolve) => setTimeout(resolve, 600));
            setMade((m) => [...m, name]);
          }}
        />
      </Cluster>
      {made.length > 0 && (
        <span className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
          Made: {made.join(", ")}
        </span>
      )}
    </Stack>
  );
}

function CheckboxDemo() {
  const [checked, setChecked] = useState(false);
  return (
    <Cluster gap={6} align="center">
      <Checkbox label="Subscribe to updates" name="checkbox-demo" checked={checked} onChange={setChecked} />
      <Cluster gap={2} align="center">
        <Checkbox checked={false} />
        <Checkbox checked={true} />
        <span className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
          presentational only (no label)
        </span>
      </Cluster>
    </Cluster>
  );
}

function RadioDemo() {
  const [plan, setPlan] = useState("self-guide");
  const plans = [
    { value: "self-guide", label: "Self-Guide" },
    { value: "light-guide", label: "Light-Guide" },
    { value: "just-a-guide", label: "Just-a-Guide" },
  ];
  return (
    <Cluster gap={6} align="center">
      {plans.map((p) => (
        <Checkbox
          key={p.value}
          variant="radio"
          label={p.label}
          name="radio-demo"
          checked={plan === p.value}
          onChange={() => setPlan(p.value)}
        />
      ))}
      <Cluster gap={2} align="center">
        <Checkbox variant="radio" checked={false} />
        <Checkbox variant="radio" checked={true} />
        <span className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
          presentational only (no label)
        </span>
      </Cluster>
    </Cluster>
  );
}

// ─── Loading ─────────────────────────────────────────────────────────────
// Every real state a `::file{...}` attachment (the Daily Log/Card file
// picker, `oxmarkdown/fileDirective.ts`) moves through, for the three
// kinds of thing people actually attach — illustrated with the REAL
// `FileDirectiveLayout` component wherever that's possible with zero
// backend, so this can never drift from what ships (see the `oxmarkdown`
// skill's "Upload is real" passage). Only the two READY photo/video
// specimens are hand-composed from the same CSS classes instead of the
// live component — those need an actually-loaded rendition, which this
// page has no real file/worker behind to produce; everything else here
// (uploading, failed, and the PDF's ready tile) needs no network at all
// and runs the exact production code path.

/** A tiny, self-contained "photo"/"video frame" standing in for a real
 * decoded image — no public asset, no backend, just enough pixels for a
 * specimen to show a real `<img>` paint instead of an empty box. */
function demoMediaSrc(bg: string, accent: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="${bg}"/><circle cx="148" cy="46" r="20" fill="${accent}"/><polygon points="0,200 70,105 115,150 155,95 200,200" fill="${accent}" opacity="0.85"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
const DEMO_PHOTO_SRC = demoMediaSrc("#cfe8ff", "#2f6fb0");
const DEMO_VIDEO_FRAME_SRC = demoMediaSrc("#2a2a33", "#8484e8");

function FileKindIconSpecimen({ label, Icon }: { label: string; Icon: ComponentType }) {
  return (
    <Stack gap={2} align="center" style={{ width: "88px" }}>
      <Surface className={sprinkles({ p: 3 })}>
        <Icon />
      </Surface>
      <SpecimenCaption>{label}</SpecimenCaption>
    </Stack>
  );
}

/** Mimics `FileDirectiveLayout`'s own row shape (`.ox-file-directive` —
 * icon/thumb, then `.ox-file-caption` with the filename label) for a
 * hand-composed specimen, so it reads consistently alongside the real-
 * component specimens beside it rather than as an isolated square. */
/** `FileDirectiveLayout`'s own two-column row (`.ox-file-media`): the
 * thumb on the left, the caption on the right — no name label at all
 * here, since a READY photo/video never shows one (only a FAILED one
 * does, see `FileDirectiveLayout`'s own "ox-file-name-label" comment). */
function DemoFileRow({ thumb, caption }: { thumb: ReactNode; caption?: ReactNode }) {
  return (
    <div className="ox-file-directive ox-file-media">
      {thumb}
      <div className="ox-file-caption">{caption}</div>
    </div>
  );
}

/** The ready-state photo thumbnail, hand-composed from the exact classes
 * `FileDirectiveLayout` itself renders once a real rendition has loaded
 * (`.ox-file-thumb`, `oxmarkdown.css`) — see this section's own header
 * for why this one specimen isn't the live component. */
function ReadyPhotoSpecimen() {
  return <DemoFileRow thumb={<img className="ox-file-thumb" src={DEMO_PHOTO_SRC} alt="IMG_1788.jpeg" title="IMG_1788.jpeg" draggable={false} />} />;
}

/** The ready-state video tile (poster + play glyph), hand-composed from
 * `FileDirectiveLayout`'s own classes/markup for the same reason. */
function ReadyVideoSpecimen() {
  return (
    <DemoFileRow
      thumb={
        <a className="ox-file-thumb ox-file-tile ox-file-tile--media" href="#" onClick={(e) => e.preventDefault()} title="Open IMG_1788.MOV" draggable={false}>
          <img className="ox-file-tile-media" src={DEMO_VIDEO_FRAME_SRC} alt="IMG_1788.MOV" draggable={false} />
          <span className="ox-file-tile-play" aria-hidden="true">
            <PlayGlyph />
          </span>
        </a>
      }
    />
  );
}

/** One state, shown as a full ROW rather than an isolated square — the
 * real `::file{...}` directive only ever appears inline in a document
 * much wider than its 74px thumb, with a caption column that fills the
 * rest of the line (`.ox-file-caption`'s own `flex: 1 1 auto`), so a
 * narrow boxed square never showed what this actually looks like in
 * place. */
function LoadingStateRow({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <Stack gap={2}>
      <SpecimenCaption>{label}</SpecimenCaption>
      <Surface className={sprinkles({ p: 4 })}>{children}</Surface>
      {note && (
        <p className={textSize.xs} style={{ color: semanticColors.textSubtle, margin: 0 }}>
          {note}
        </p>
      )}
    </Stack>
  );
}

function LoadingTypeRow({
  label,
  uploading,
  uploadingNote,
  failed,
  failedNote,
  ready,
  readyNote,
}: {
  label: string;
  uploading: ReactNode;
  uploadingNote?: string;
  failed: ReactNode;
  failedNote?: string;
  ready: ReactNode;
  readyNote?: string;
}) {
  return (
    <Stack gap={4}>
      <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
        {label}
      </div>
      <Stack gap={6} style={{ maxWidth: "560px" }}>
        <LoadingStateRow label="Uploading" note={uploadingNote ?? "Local preview (the file's own bytes, zero network yet), with a progress bar right below it."}>
          {uploading}
        </LoadingStateRow>
        <LoadingStateRow label="Failed" note={failedNote ?? "Same preview, dimmed, red border. Second column: the name (only shown here, on failure), the real error message, Retry, then the caption editor below both."}>
          {failed}
        </LoadingStateRow>
        <LoadingStateRow label="Ready" note={readyNote ?? "The real, uploaded file."}>
          {ready}
        </LoadingStateRow>
      </Stack>
    </Stack>
  );
}

function LoadingSection() {
  return (
    <Section id="loading" title="Loading">
      <Stack gap={10}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "620px" }}>
          Every state a <Code>::file{"{...}"}</Code> attachment (the Daily
          Log/Card file picker, <Code>oxmarkdown/fileDirective.ts</Code>)
          moves through, for the three kinds of thing people actually
          attach. The Uploading/Failed specimens below are the real{" "}
          <Code>FileDirectiveLayout</Code> component, fed a local preview
          the same way <Code>oxmarkdown/localFilePreview.ts</Code> does in
          production — nothing here is faked beyond the demo image itself.
        </p>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "620px" }}>
          Two shapes, not three (2026-11-01): a photo/video is two
          columns — the real picture on the left, its caption editor on
          the right, with its name (quiet, not bold) shown ONLY on a
          failed upload, above the real error reason, since beside an
          actual picture the filename alone was never useful; everything
          else is one compact line — a small kind icon directly beside its
          name, always — since a PDF doesn't need or deserve the same
          74px footprint a picture gets. Each row below shows the FULL
          width this looks like in place, not an isolated square, since
          that's the only way it ever
          actually appears in a real document.
        </p>

        <LoadingTypeRow
          label="Photo"
          uploading={<FileDirectiveLayout name="IMG_1788.jpeg" contentType="image/jpeg" localPreviewSrc={DEMO_PHOTO_SRC} uploadProgress={0.4} caption={null} />}
          failed={
            <FileDirectiveLayout
              name="IMG_1788.jpeg"
              contentType="image/jpeg"
              localPreviewSrc={DEMO_PHOTO_SRC}
              uploadError
              uploadErrorMessage="The upload failed (500)."
              onRetry={() => {}}
              caption={null}
            />
          }
          ready={<ReadyPhotoSpecimen />}
          readyNote='A real thumbnail rendition, click-to-zoom. Shows the ORIGINAL (not yet cropped) for a few seconds if the worker has not made the thumb yet — correct, except a HEIC photo on Chrome briefly mis-renders as a generic file tile in that gap (Chrome cannot decode HEIC at all).'
        />

        <LoadingTypeRow
          label="Video"
          uploading={<FileDirectiveLayout name="IMG_1788.MOV" contentType="video/quicktime" localPreviewSrc={DEMO_VIDEO_FRAME_SRC} uploadProgress={0.72} caption={null} />}
          failed={
            <FileDirectiveLayout
              name="IMG_1788.MOV"
              contentType="video/quicktime"
              localPreviewSrc={DEMO_VIDEO_FRAME_SRC}
              uploadError
              uploadErrorMessage="Failed to fetch — the connection was interrupted partway through."
              onRetry={() => {}}
              caption={null}
            />
          }
          ready={<ReadyVideoSpecimen />}
          readyNote="A poster rendition once the worker has made one, with a play glyph — opens the original; not an inline player. Added 2026-11-01 (previously a video never got a poster here at all, only the generic kind-label tile below)."
        />

        <LoadingTypeRow
          label="File (PDF, etc.)"
          uploading={<FileDirectiveLayout name="site-plan.pdf" contentType="application/pdf" uploadProgress={0.15} caption={null} />}
          uploadingNote="No picture to preview — the icon+name row shows immediately (from the filename alone, before any network call), with a progress bar right below it."
          failed={
            <FileDirectiveLayout
              name="site-plan.pdf"
              contentType="application/pdf"
              uploadError
              uploadErrorMessage="The upload failed (413) — the file is larger than the server allows."
              onRetry={() => {}}
              caption={null}
            />
          }
          failedNote="The icon+name tint red; the real error message and Retry sit below, same as every other kind."
          ready={<FileDirectiveLayout name="site-plan.pdf" contentType="application/pdf" fileId="demo-pdf" caption={null} />}
          readyNote="Nothing to wait on — no rendition exists for a non-image/video file, so this is correct the instant it is picked. Now a clickable link (opens the original), same row as every other state for this kind."
        />

        <Stack gap={3}>
          <div className={groupLabelClass} style={{ color: semanticColors.textBrand }}>
            Generic file icons
          </div>
          <Cluster gap={4}>
            <FileKindIconSpecimen label="PDF" Icon={FileTypePdfIcon} />
            <FileKindIconSpecimen label="DOC" Icon={FileTypeDocIcon} />
            <FileKindIconSpecimen label="DOCX" Icon={FileTypeDocxIcon} />
            <FileKindIconSpecimen label="TXT" Icon={FileTypeTxtIcon} />
            <FileKindIconSpecimen label="ZIP" Icon={FileTypeZipIcon} />
            <FileKindIconSpecimen label="Other" Icon={FileSmileIcon} />
          </Cluster>
          <p className={textSize.xs} style={{ color: semanticColors.textSubtle, margin: 0 }}>
            Picked by the filename's extension first, falling back to
            content type (<Code>FileKindIcon.tsx</Code>'s <Code>fileKindIcon</Code>).
            Real glyphs from{" "}
            <a href="https://tabler.io/icons" target="_blank" rel="noopener noreferrer" className={link}>
              Tabler Icons
            </a>{" "}
            (MIT), copied directly rather than pulled in as a dependency.
          </p>
        </Stack>

        <p className={textSize.xs} style={{ color: semanticColors.textSubtle, maxWidth: "620px" }}>
          Known gaps, not yet addressed: the progress bar is only ever
          REAL (smoothly filling, chunk by chunk) for a chunked upload
          (≥100 MB, <Code>vaultUpload.ts</Code>'s own threshold) — a plain{" "}
          <Code>fetch()</Code>-based small upload has no browser API for
          incremental byte progress at all, so its bar just jumps from
          empty to full right before it resolves.
        </p>
      </Stack>
    </Section>
  );
}

// ─── Boxes & Cards ───────────────────────────────────────────────────────

function BoxesSection() {
  return (
    <Section id="boxes" title="Boxes & Cards">
      <Stack gap={6}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>Surface</Code> from <Code>stamps/Surface</Code> — the base
          card/panel primitive most "boxed" UI should sit inside
          (dialogs, dropdown panels, menus, list rows). Border +{" "}
          <Code>surfaceCard</Code> background + 8px radius, baked in.
        </p>

        <Grid gap={4} minColumnWidth={220} style={{ alignItems: "start" }}>
          <Surface className={sprinkles({ p: 5 })}>
            <Stack gap={2}>
              <p className={textSize.sm} style={{ color: semanticColors.textPrimary, margin: 0 }}>
                A plain, static panel.
              </p>
              <SpecimenCaption>{"<Surface>"}</SpecimenCaption>
            </Stack>
          </Surface>

          <Surface hoverable className={sprinkles({ p: 5 })}>
            <Stack gap={2}>
              <p className={textSize.sm} style={{ color: semanticColors.textPrimary, margin: 0 }}>
                Hover me — border + shadow. Wrap in a <Code>{"<Link>"}</Code>{" "}
                or give it an <Code>onClick</Code>.
              </p>
              <SpecimenCaption>{"<Surface hoverable>"}</SpecimenCaption>
            </Stack>
          </Surface>

          <Surface className={sprinkles({ p: 5 })}>
            <Stack gap={3}>
              <p className={textSize.sm} style={{ color: semanticColors.textPrimary, margin: 0 }}>
                A nested section, border-only — no second background
                stacked on top of this Surface's own.
              </p>
              <div className={`${surfaceBorderOnly} ${sprinkles({ p: 3 })}`}>
                <SpecimenCaption>surfaceBorderOnly</SpecimenCaption>
              </div>
            </Stack>
          </Surface>
        </Grid>
      </Stack>
    </Section>
  );
}

// ─── Badges & Chips ───────────────────────────────────────────────────

const BADGE_VARIANTS: Array<{ variant: NonNullable<BadgeVariants>["variant"]; label: string }> = [
  { variant: "neutral", label: "Neutral" },
  { variant: "success", label: "Complete" },
  { variant: "warning", label: "Pending" },
  { variant: "danger", label: "Overdue" },
  { variant: "accent", label: "Featured" },
];

/** Self-contained — owns its own active state so it can drop into this
 * page without wiring anything up, same idea as `HamburgerNeqDemo`. */
function ChipDemo({ tone }: { tone?: "warning" }) {
  const [active, setActive] = useState(false);
  return (
    <Chip active={active} tone={tone} onClick={() => setActive((a) => !a)}>
      {tone ? (active ? "Asking (warning)" : "Click to ask") : active ? "Active filter" : "Click to activate"}
    </Chip>
  );
}

function BadgesSection() {
  return (
    <Section id="badges" title="Badges & Chips">
      <Stack gap={8}>
        <Stack gap={3}>
          <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            <Code>Badge</Code> from <Code>stamps/Badge</Code> — a semantic
            status pill. Pass <Code>variant</Code>; don't hand-roll a
            pill with inline colors (they won't flip for dark mode).
          </p>
          <Cluster gap={4}>
            {BADGE_VARIANTS.map((b) => (
              <Stack key={b.variant} gap={1} align="flex-start">
                <Badge variant={b.variant}>{b.label}</Badge>
                <SpecimenCaption>{b.variant}</SpecimenCaption>
              </Stack>
            ))}
          </Cluster>
        </Stack>

        <Stack gap={3}>
          <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
            <Code>Chip</Code> from <Code>stamps/Chip</Code> — a filter or
            category tag. Read-only by default; pass <Code>onClick</Code>{" "}
            to make it an interactive single-select toggle (adds the
            pointer cursor + keyboard support for free). An interactive
            chip is outlined — not filled — while unselected, so it never
            gets mistaken for the plain read-only tag at rest (cursor
            alone isn't enough: it's invisible without a mouse, and
            doesn't exist at all on touch). <Code>tone="warning"</Code>{" "}
            makes a pressed chip yellow, for a choice that asks something
            of other people while it is on (No.3's "I need"); it changes
            nothing on a chip that isn't pressed.
          </p>
          <Cluster gap={3} align="center">
            <Chip>Read-only tag</Chip>
            <ChipDemo />
            <ChipDemo tone="warning" />
          </Cluster>
        </Stack>
      </Stack>
    </Section>
  );
}

// ─── Overlays ────────────────────────────────────────────────────────

/** Self-contained — owns the open state a real call site would wire up
 * itself, same idea as `HamburgerNeqDemo`/`ChipDemo`. */
function ModalDemo() {
  const [open, setOpen] = useState(false);
  return (
    <Stack gap={2} align="flex-start">
      <button
        type="button"
        className={button({ variant: "outline" })}
        style={{ padding: "8px 16px", display: "inline-flex" }}
        onClick={() => setOpen(true)}
      >
        Open modal
      </button>
      <SpecimenCaption>{'<Modal open={open} onClose={...} title="...">'}</SpecimenCaption>
      <Modal open={open} onClose={() => setOpen(false)} title="Example Modal">
        <p className={textSize.sm} style={{ color: semanticColors.textPrimary }}>
          Closes on a backdrop click, Escape, or the Close button below —
          nothing else to wire up.
        </p>
      </Modal>
    </Stack>
  );
}

function OverlaysSection() {
  return (
    <Section id="overlays" title="Overlays">
      <Stack gap={4}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>Modal</Code> from <Code>stamps/Modal</Code> — a
          dependency-free centered dialog: full-screen backdrop + a
          centered <Code>Surface</Code> panel. You own the{" "}
          <Code>open</Code> state and the trigger; the modal handles
          closing itself.
        </p>
        <ModalDemo />
      </Stack>
    </Section>
  );
}

// ─── Menus ───────────────────────────────────────────────────────────

function MoreMenuDemo() {
  return (
    <MoreMenu
      items={[
        { label: "Rename", onClick: () => {} },
        { label: "Duplicate", onClick: () => {} },
        { label: "Delete", onClick: () => {}, danger: true },
      ]}
    />
  );
}

function StatusStripDemo() {
  return (
    <StatusStrip
      label="Order status"
      items={[
        { id: "a", label: "Drawings", note: "Done", mark: "full" },
        { id: "b", label: "Permit", note: "Waiting on the city", mark: "dashed", strong: true, loud: true },
        { id: "c", label: "Materials", note: "Not started", mark: "faint", strong: true },
      ]}
    />
  );
}

function MenusSection() {
  return (
    <Section id="menus" title="Menus">
      <Stack gap={4}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>MoreMenu</Code> from <Code>stamps/MoreMenu</Code> — a
          small <Code>Surface</Code> action menu. Defaults to a{" "}
          <Code>CircleButton</Code> + oversized "•••" (<Code>MoreIcon</Code>)
          trigger — pass your own <Code>trigger</Code> render prop instead
          if you need a different one. Open state, outside-click,
          Escape, and flip/shift positioning near the viewport edge are
          all handled for you; you only supply <Code>items</Code>.
        </p>
        <MoreMenuDemo />
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>StatusStrip</Code> from <Code>stamps/StatusStrip</Code>: a fixed few things and where each stands. A name, a word of
          status and a rule over it (<Code>full</Code>, <Code>dashed</Code>, <Code>faint</Code>). No counts. Its labels can be links
          or buttons of your own. It stacks on a narrow window.
        </p>
        <StatusStripDemo />
      </Stack>
    </Section>
  );
}

// ─── Collections ─────────────────────────────────────────────────────────

const DEMO_FRUITS = ["Apple", "Banana", "Cherry", "Date", "Elderberry"];

/** Self-contained — owns its own query state, same idea as the other
 * `*Demo` components on this page. A real call site would drive
 * `searchInputProps`' `value`/`onChange` from wherever the actual list
 * lives instead. */
function SearchCollectionDemo() {
  const [query, setQuery] = useState("");
  const filtered = query
    ? DEMO_FRUITS.filter((f) => f.toLowerCase().includes(query.trim().toLowerCase()))
    : DEMO_FRUITS;

  return (
    <div style={{ maxWidth: "320px" }}>
      <SearchCollection
        items={filtered}
        getKey={(item) => item}
        renderItem={(item) => (
          <div className={`${textSize.sm} ${sprinkles({ p: 2 })}`} style={{ color: semanticColors.textPrimary }}>
            {item}
          </div>
        )}
        emptyState={
          <p className={textSize.sm} style={{ color: semanticColors.textSubtle, margin: 0 }}>
            No matches.
          </p>
        }
        searchInputProps={{
          label: "Search fruits",
          name: "fruit-search",
          value: query,
          onChange: (e) => setQuery(e.target.value),
          placeholder: "Search…",
        }}
        height={180}
      />
    </div>
  );
}

function CaretDemo() {
  const [open, setOpen] = useState(false);
  return (
    <Stack gap={1}>
      <Cluster gap={2} align="center">
        <DisclosureCaret open={open} onToggle={() => setOpen(!open)} label="Note and date for site" />
        <span>site</span>
        <span className={textTone.subtle}>$41,000</span>
        <button type="button" className={`${link} ${linkOff}`} disabled>
          Edit
        </button>
      </Cluster>
      {open && <p className={`${textSize.sm} ${textTone.danger} ${sprinkles({ m: 0 })}`}>What opens is the caller's to draw.</p>}
    </Stack>
  );
}

function SwitchDemo() {
  const [on, setOn] = useState(true);
  return <Switch checked={on} onChange={setOn} label="Show the fine print" />;
}

function PageRailDemo() {
  const [page, setPage] = useState(1);
  return (
    <div className={sprinkles({ display: "flex", gap: 3 })} style={{ height: 240, maxWidth: 480 }}>
      <PageRail label="Example pages" count={6} current={page} onSelect={setPage}
        preview={(n) => (
          <span style={{ display: "block", aspectRatio: "3 / 4", background: semanticColors.surfaceCard, padding: 6 }}>
            {Array.from({ length: n + 1 }, (_, i) => (
              <span key={i} style={{ display: "block", height: 2, marginBottom: 4, background: semanticColors.fieldBorder }} />
            ))}
          </span>
        )}
      />
      <Surface className={sprinkles({ p: 4 })} style={{ flex: 1 }}>Page {page} of 6</Surface>
    </div>
  );
}

function CollectionsSection() {
  return (
    <Section id="collections" title="Collections">
      <Stack gap={4}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>SearchCollection</Code> from{" "}
          <Code>stamps/SearchCollection</Code> — a <Code>Surface</Code>{" "}
          shell for "search/filter a list, optionally add a new entry":
          a fixed-height scrollable list on top, a search field below.
          It owns layout only, not data — wire your own filtering (like
          the demo below) or submit-to-create.
        </p>
        <SearchCollectionDemo />
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>PageRail</Code> from <Code>stamps/PageRail</Code> — a scrolling strip of selectable previews.
          Supply a one-based current page, count, preview renderer and onSelect callback.
          The rail follows the current page without scrolling its parent.
        </p>
        <PageRailDemo />
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>SearchField</Code> from <Code>stamps/SearchField</Code>: the
          search bar on its own, the same one <Code>SearchCollection</Code>{" "}
          uses. Every search bar in the app is this.
        </p>
        <div style={{ maxWidth: "320px" }}>
          <SearchField label="Search" name="search-field-demo" placeholder="Search…" />
        </div>
        <SpecimenCaption>{'<SearchField label="Search" name="q" placeholder="Search…" />'}</SpecimenCaption>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>Disclosure</Code> from <Code>stamps/Disclosure</Code>: the
          twirl-down. A row in a list that opens in place to show more and
          closes again, without leaving the page. A native{" "}
          <Code>{"<details>"}</Code>, so it works with the keyboard and
          without JavaScript. Stack them for a list that expands one row at
          a time (the Maker's projects and humans).
        </p>
        <Surface className={sprinkles({ px: 3 })} style={{ maxWidth: "480px" }}>
          <Disclosure summary={<span className={textSize.sm}>Crouch Casita <span style={{ color: semanticColors.textSubtle }}>· 7 people</span></span>}>
            <p className={textSize.sm} style={{ margin: 0 }}>Who's on it, and the controls to change that, twirl down here.</p>
          </Disclosure>
          <Disclosure summary={<span className={textSize.sm}>Coronado ADU <span style={{ color: semanticColors.textSubtle }}>· 1 person</span></span>}>
            <p className={textSize.sm} style={{ margin: 0 }}>Each row opens on its own; the others stay put.</p>
          </Disclosure>
        </Surface>
        <SpecimenCaption>{'<Disclosure summary={<span>Crouch Casita</span>}>…</Disclosure>'}</SpecimenCaption>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>Ledger</Code> and <Code>LedgerRow</Code> from{" "}
          <Code>stamps/Ledger</Code>: a typed ledger. Rows of a name and a
          few figures that line up down the page with no ruled cells. The
          figure columns are counted in characters and sit against the right
          edge, so a row inside a twirl-down still lines up; give the{" "}
          <Code>Disclosure</Code> its <Code>flush</Code> prop there. On a
          phone the name takes its own line and the labelled figures sit
          under the number. <Code>ink</Code> from <Code>stamps/ink.css</Code>{" "}
          colours a figure by what it is based on (guess, estimate, invoice,
          paid), each with its night pair; <Code>pen</Code> is a person's
          own handwriting and <Code>margin</Code> a small typed line code
          worked out. Never put a worked-out figure in the pen.{" "}
          <Code>LedgerShare</Code> wraps a row and draws its share of the
          largest figure behind it, against the right edge (and, with{" "}
          <Code>spent</Code>, a darker layer over it for how much of that
          is used up, a step darker again with <Code>done</Code>); give it the
          shares of the rows above and below and the ends curve into each
          other.
        </p>
        <Surface className={sprinkles({ p: 3 })} style={{ maxWidth: "640px" }}>
          <Ledger columns={["10ch", "10ch", "5ch", "10ch"]} label="A ledger">
            <LedgerRow tone="head" name="" figures={[{ value: "yay!" }, { value: null }, { value: null }, { value: "oops" }]} />
            <LedgerShare share={1} after={30 / 41}>
            <Disclosure
              flush
              summary={
                <LedgerRow tone="group" name="Site" figures={[{ label: "yay!", value: "$38,950" }, { value: "$41,000" }, { value: null }, { label: "oops", value: "$43,050" }]} />
              }
            >
              <LedgerRow
                name="Demo and remediation"
                figures={[{ label: "yay!", value: "$38,950" }, { value: <span className={ink({ basis: "invoice" })}>$41,000</span> }, { value: "95%" }, { label: "oops", value: "$43,050" }]}
              />
              <p className={pen} style={{ margin: "0 0 2px 20px" }}>
                Trent's final invoice. <span className={marginText}>Austin, Jul 14</span>
              </p>
              <p className={marginText} style={{ margin: "0 0 2px 20px" }}>
                ✓ invoices $41,000
              </p>
            </Disclosure>
            </LedgerShare>
            <LedgerShare share={30 / 41} before={1}>
            <LedgerRow
              tone="group"
              name="Taxes"
              figures={[{ label: "yay!", value: "$24,000" }, { value: <span className={ink({ basis: "guess" })}>$30,000</span> }, { value: "80%" }, { label: "oops", value: "$36,000" }]}
            />
            </LedgerShare>
            <LedgerRow tone="total" name="Total" figures={[{ label: "yay!", value: "$62,950" }, { value: "$71,000" }, { value: null }, { label: "oops", value: "$79,050" }]} />
          </Ledger>
        </Surface>
        <SpecimenCaption>{'<Ledger columns={["10ch", "10ch", "5ch", "10ch"]}><LedgerRow name="Taxes" figures={[{ label: "yay!", value: "$24,000" }, …]} /></Ledger>'}</SpecimenCaption>
        <Cluster gap={3} className={sprinkles({ fontFamily: "mono" })}>
          {(["guess", "estimate", "invoice"] as const).map((basis) => (
            <span key={basis} className={ink({ basis })}>
              {basis}
            </span>
          ))}
        </Cluster>
        <SpecimenCaption>{'<span className={ink({ basis: "invoice" })}>$41,000</span>'}</SpecimenCaption>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          Colour marks what still needs work: a guess and an estimate. An
          invoice is known and takes the page's own ink.{" "}
          <Code>paidInk</Code> is for money that has moved: Nopal's green
          two rungs darker by day (cactus 700) and a rung paler at night
          (cactus 200), so it is the brand's green and not a link. Use{" "}
          <Code>paidInk</Code>, not the rungs.
        </p>
        <Cluster gap={3} className={sprinkles({ fontFamily: "mono" })}>
          <span className={paidInk}>$35,000 paid</span>
        </Cluster>
        <SpecimenCaption>{'<span className={paidInk}>$35,000</span>'}</SpecimenCaption>
        <Surface className={sprinkles({ p: 3 })} style={{ maxWidth: "520px" }}>
          <Ledger columns={["10ch"]} label="Shares, with what is spent">
            <LedgerShare share={0.9} after={0.6} spent={0.45} spentAfter={0.6}>
              <LedgerRow name="Half spent" figures={[{ value: "$90,000" }]} />
            </LedgerShare>
            <LedgerShare share={0.6} before={0.9} after={0.3} spent={0.6} spentBefore={0.45} spentAfter={0.4} done>
              <LedgerRow name="Done" figures={[{ value: "$60,000" }]} />
            </LedgerShare>
            <LedgerShare share={0.3} before={0.6} spent={0.4} spentBefore={0.6}>
              <LedgerRow name="Over" figures={[{ value: "$30,000" }]} />
            </LedgerShare>
          </Ledger>
        </Surface>
        <SpecimenCaption>{'<LedgerShare share={0.6} spent={0.6} done>…</LedgerShare>'}</SpecimenCaption>
        <Surface className={sprinkles({ p: 3 })} style={{ maxWidth: "640px" }}>
          <Ledger columns={["12ch", "18ch", "12ch"]} label="A figure with its reach">
            <LedgerRow tone="head" name="" figures={[{ align: "center", value: "yay!" }, { align: "center", value: "cost" }, { align: "center", value: "oops" }]} />
            <LedgerRow
              name="a figure that could land either side"
              figures={[
                { align: "center", label: "yay!", value: "$60,775" },
                {
                  align: "center",
                  value: (
                    <LedgerReach>
                      <LedgerUnder note="85%">$71,500</LedgerUnder>
                    </LedgerReach>
                  ),
                },
                { align: "center", label: "oops", value: "$82,225" },
              ]}
            />
            <LedgerRow
              name="a figure that is certain: no reach"
              figures={[{ align: "center", label: "yay!", value: "$9,000" }, { align: "center", value: <LedgerUnder note="100%">$9,000</LedgerUnder> }, { align: "center", label: "oops", value: "$9,000" }]}
            />
          </Ledger>
        </Surface>
        <SpecimenCaption>{'<LedgerReach><LedgerUnder note="85%">$71,500</LedgerUnder></LedgerReach>, in a figure with align: "center"'}</SpecimenCaption>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          A row's name is words, in the app's own type; only the figures are
          typed. <Code>rowWords</Code> from <Code>stamps/ledger.css</Code> is
          that type on its own, for a name that is not a <Code>LedgerRow</Code>'s.
        </p>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          What sits around a ledger's rows, from <Code>stamps/ledgerParts.css</Code>,
          each one a class on an element you already have: <Code>inset()</Code>,
          the ruled block that opens under a row (<Code>{"inset({ indent: true })"}</Code> sets
          it in under the row's name); <Code>part</Code>, a labelled part
          inside it; <Code>group</Code>, a group of rows ruled off from the one
          above; <Code>plainRow</Code>, a row with nothing to open;{" "}
          <Code>editRow</Code>, <Code>editName</Code>, <Code>editFigures</Code> and{" "}
          <Code>editCell</Code>, a row a ledger is edited in; <Code>foot</Code> and{" "}
          <Code>scroll</Code>, a panel of such rows; <Code>short</Code> and{" "}
          <Code>fill</Code>, a box for a short number and one that takes the
          room left; <Code>timeline</Code>, <Code>timelineButton</Code>,{" "}
          <Code>timelineDay</Code> and <Code>timelineSlider</Code>, a day and a
          slider over it; <Code>frame</Code>, a document in a window. The
          Budget is drawn with all of them (<Code>BudgetView.tsx</Code>).
        </p>
        <Surface className={sprinkles({ p: 3 })} style={{ maxWidth: "640px" }}>
          <Ledger columns={["12ch"]} label="A row opened">
            <LedgerRow name="a row, opened" figures={[{ value: "$9,000" }]} />
            <div className={ledgerParts.inset()}>
              <div className={`${marginText} ${ledgerParts.part}`}>
                <span>payments</span>
                <span>paid $9,000 directly · Jul 20, 2026</span>
              </div>
              <div className={`${marginText} ${ledgerParts.part}`}>
                <span>history</span>
                <span>Apr 22, 2026 · $11,000 at 90% · guess</span>
              </div>
            </div>
            <div className={ledgerParts.plainRow}>
              <LedgerRow name="a row with nothing to open" figures={[{ value: "$2,500" }]} />
            </div>
          </Ledger>
        </Surface>
        <SpecimenCaption>{'<div className={inset()}><div className={`${margin} ${part}`}><span>payments</span><span>…</span></div></div>'}</SpecimenCaption>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>DisclosureCaret</Code> from <Code>stamps/Disclosure</Code>: the
          twirl-down's chevron as a button of its own, for a row that holds
          boxes to type in and so can't be one big click. <Code>textTone</Code> from{" "}
          <Code>stamps/typography.css</Code>: <Code>subtle</Code> for what is
          read second, <Code>danger</Code> for what went wrong. <Code>linkOff</Code> from{" "}
          <Code>stamps/link.css</Code>, beside <Code>link</Code>, on a button
          that can't be pressed just now.
        </p>
        <CaretDemo />
        <SpecimenCaption>{'<DisclosureCaret open={open} onToggle={() => setOpen(!open)} label="Note and date for site" />'}</SpecimenCaption>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "480px" }}>
          <Code>Switch</Code> from <Code>stamps/Switch</Code>: on or off,
          taking effect as it is flipped. A <Code>Checkbox</Code> is a choice
          saved with a form; a row of <Code>Chip</Code>s picks one of several.
        </p>
        <SwitchDemo />
        <SpecimenCaption>{'<Switch checked={on} onChange={setOn} label="Show the fine print" />'}</SpecimenCaption>
      </Stack>
    </Section>
  );
}

// ─── Candidates ──────────────────────────────────────────────────────────────
// Components built in the app that may move into stamps: generic, no app
// code, plain CSS on stamps' semantic variables until one graduates
// (`fruits/app/tests/stampsCandidates.test.ts` holds them to that).

const DEMO_SLOPE = [
  { key: "flat", label: "Flat" },
  { key: "rolling", label: "Rolling" },
  { key: "uphill", label: "Uphill" },
  { key: "steep", label: "Steep" },
  { key: "oh-crap", label: "Oh crap" },
] as const;
type DemoSlopeKey = (typeof DEMO_SLOPE)[number]["key"];

const DEMO_TABS = ["efforts", "photos", "files", "costs", "logbook"] as const;

function ChipPickerDemo() {
  const options = [
    { key: "org", label: "Nopal" },
    { key: "lead", label: "Nopal → Leadership" },
    { key: "ops", label: "Nopal → Ops" },
    { key: "crouch-clients", label: "Crouch Casita: the clients" },
    { key: "crouch-team", label: "Crouch Casita: the team" },
  ];
  const [value, setValue] = useState("lead");
  return (
    <span className={textSize.sm} style={{ display: "inline-flex", alignItems: "center", gap: 5, color: semanticColors.textSubtle }}>
      Sent v2 to <ChipPicker options={options} value={value} onPick={setValue} label="Who this letter is for" /> <TimeAgo date={Date.now() - 3 * 60 * MINUTE_MS} />
    </span>
  );
}

function CandidatesSection() {
  const [full, setFull] = useState<DemoSlopeKey | null>(null);
  const [compact, setCompact] = useState<DemoSlopeKey | null>("uphill");
  const [flagUp, setFlagUp] = useState(false);
  const [paper, setPaper] = useState<string | null>(null);
  const [params] = useSearchParams();
  const requested = params.get("demoTab");
  const tab = DEMO_TABS.find((t) => t === requested) ?? "efforts";

  return (
    <Section id="candidates" title="Stamps Candidates">
      <Stack gap={10}>
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle, maxWidth: "560px" }}>
          In <Code>fruits/app/components/stamps-candidates</Code>: built for
          the dashboard and the project page, kept free of app code so one
          that earns its place moves into <Code>packages/stamps</Code> with
          its CSS rewritten in vanilla-extract, and one that doesn't is
          deleted.
        </p>

        <Stack gap={3}>
          <SpecimenCaption>
            ChipPicker: a choice made inside a sentence. The current choice is a Chip with a caret; clicking it opens a popover holding a
            SearchCollection of the options, filtered as you type (MoreMenu does the popover, so it flips to fit). The letter page's send line
            uses it for who a letter goes to.
          </SpecimenCaption>
          <ChipPickerDemo />
        </Stack>

        <Stack gap={3}>
          <SpecimenCaption>SlopeGauge: a slope set by tapping a word (the Steep-o-meter wraps it)</SpecimenCaption>
          <Cluster gap={8} align="flex-end">
            <div style={{ width: 360, maxWidth: "100%" }}>
              <SlopeGauge options={DEMO_SLOPE} chosen={full} onChoose={setFull} caption="How steep is this stretch?" />
            </div>
            <div style={{ width: 260, maxWidth: "100%" }}>
              <SlopeGauge options={DEMO_SLOPE} chosen={compact} onChoose={setCompact} caption="Compact" size="compact" />
            </div>
          </Cluster>
        </Stack>

        <Stack gap={3}>
          <SpecimenCaption>
            Pack: always drawn, a letter set in the top of it, filled, when one is waiting; never a number, and nothing that shows weight (the
            project page's letters; it took the mailbox's place on 2026-11-30). One ink, a 3 unit line with round ends, the way SlopeGauge is
            drawn. The third one toggles.
          </SpecimenCaption>
          <Cluster gap={10} align="flex-end">
            <Pack letterWaiting={false} onOpen={() => {}} label={<span className={textSize.xs}>Mail</span>} description="Pack. No letter waiting." />
            <Pack letterWaiting onOpen={() => {}} label={<span className={textSize.xs}>Mail</span>} description="Pack. Someone left you a letter." />
            <Pack
              letterWaiting={flagUp}
              onOpen={() => setFlagUp((up) => !up)}
              label={<span className={textSize.xs}>Tap me</span>}
              description="A pack whose letter comes and goes"
              height={160}
            />
            {/* The pennant: something worked out by code wants a look. Not mail. */}
            <Pack letterWaiting={false} pennantUp onOpen={() => {}} label={<span className={textSize.xs}>Mail</span>} description="Pack. No letter waiting. Something on the budget wants a look." />
          </Cluster>
        </Stack>

        <Stack gap={3}>
          <SpecimenCaption>
            Envelope and OpenSheet: the Letters desk's paper. A sent letter is a sealed envelope, address side up: who it is from where a
            return address goes, who it went to and its title where the address goes, a stamp, and the day it was sent as the postmark.
            Your own has its stamp filled. A draft is a sheet lying open, with its folds and writing that stops partway. Both take a slight
            lean and put whatever they are handed under the paper. Compared against PinnedCard, which is taped to a wall.
          </SpecimenCaption>
          <Cluster gap={6} align="flex-start">
            <Envelope from="From Lucas" to="To the clients" title="Where the framing stands" href="#" sent="Sent Nov 12, 2026" tilt={-0.8} />
            <Envelope from="From you" to="To the team" title="About the windows" href="#" sent="Sent Nov 14, 2026, updated" own tilt={0.6} />
            <OpenSheet title="Notes for the walkthrough" href="#" to="To the clients" tilt={-0.5} />
          </Cluster>
        </Stack>

        <Stack gap={3}>
          <SpecimenCaption>CardTabs: recipe cards in a box, one link per tab</SpecimenCaption>
          <CardTabs
            label="Demo"
            active={tab}
            tabs={DEMO_TABS.map((t) => ({
              key: t,
              label: t[0].toUpperCase() + t.slice(1),
              to: `?demoTab=${t}#candidates`,
            }))}
          >
            <p className={textSize.sm}>The {tab} card is open.</p>
          </CardTabs>
        </Stack>

        <Stack gap={3}>
          <SpecimenCaption>PinnedCard in a PinnedCardWall: the Logbook's cards</SpecimenCaption>
          <PinnedCardWall>
            <PinnedCard title="Lucas J" label="Wed, Aug 26">
              <p className={textSize.sm}>Working with Beaudy and Gerald on site today.</p>
            </PinnedCard>
            <PinnedCard title="James W" label="Thu, Sep 24">
              <p className={textSize.sm}>Windows arrived.</p>
            </PinnedCard>
            <PinnedCard title="Austin" label="Tue, Sep 22">
              <p className={textSize.sm}>The sheet metal shop sent the invoice for the eave flashing and drip edge today. Net 30.</p>
            </PinnedCard>
          </PinnedCardWall>
        </Stack>

        <Stack gap={3}>
          <SpecimenCaption>PaperPile: papers to look at while doing something else (the letter desk's brief, talk and outline). The first slip is what is under the pile, and shows unless a paper is up</SpecimenCaption>
          <div style={{ minHeight: 320, maxWidth: 560 }}>
            <PaperPile
              aria-label="Demo papers"
              under="Preview"
              up={paper}
              onUp={setPaper}
              sheets={[
                { key: "brief", label: "The brief", content: <p className={textSize.sm}>What the record says, to read before writing.</p> },
                { key: "talk", label: "Talk it through", status: "writing…", content: <p className={textSize.sm}>The writer's own words.</p> },
                { key: "outline", label: "The outline", content: <p className={textSize.sm}>The order the letter goes in.</p> },
              ]}
            />
            <p className={textSize.sm} style={{ color: semanticColors.textSubtle }}>
              Whatever is here is covered while a sheet is up.
            </p>
          </div>
        </Stack>
      </Stack>
    </Section>
  );
}

// ─── Main ────────────────────────────────────────────────────────────────────

export default function MakerStamps() {
  const activeId = useScrollSpy(ALL_SECTION_IDS);

  return (
    <AppLayout>
      <DrawerContent drawer={<CategoryNav activeId={activeId} />} title="Sections">
        <CenterContent>
          <Stack gap={16}>
            <div>
              <h1
                className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold", mb: 2 })}`}
                style={{ color: semanticColors.textPrimary }}
              >
                Stamps
              </h1>
              <p className={textSize.sm} style={{ color: semanticColors.textSubtle }}>
                Our design system — tokens, components, and patterns for
                the Fruits app. Built entirely with <Code>stamps</Code>{" "}
                primitives, no Tailwind — a clean-slate rebuild of the
                classic guide, which this page fully replaces.
              </p>
            </div>

            <ColorsSection />
            <TypographySection />
            <SpacingSection />
            <IconsSection />
            <DatesSection />

            <LayoutSection />

            <ButtonsSection />
            <LinksSection />
            <CopyActionsSection />
            <FormInputsSection />
            <LoadingSection />
            <BoxesSection />
            <BadgesSection />
            <OverlaysSection />
            <MenusSection />
            <CollectionsSection />

            <CandidatesSection />
          </Stack>
        </CenterContent>
      </DrawerContent>
    </AppLayout>
  );
}
