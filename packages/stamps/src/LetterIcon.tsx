// packages/stamps/src/LetterIcon.tsx
//
// A letter: a sealed envelope, the one that stands out of the older
// project pages' pack (`fruits/app/components/Pack.tsx`), drawn small
// enough for the end of a row. `currentColor`, like the other glyphs here.
export function LetterIcon() {
  return (
    <svg width={20} height={15} viewBox="0 0 66 50" fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="3" y="3" width="60" height="44" />
      <path d="M5 6 L33 27 L61 6" />
    </svg>
  );
}
