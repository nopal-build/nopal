// app/modules/website/organizationJsonLd.ts
//
// Structured "who we are" data (schema.org JSON-LD) that search engines read
// to understand Nopal as an entity: what it does, that it serves clients
// remotely, and who the experts are. Rendered on the home page only (see
// `_website._index.tsx`'s `meta`) -- organization markup belongs on one
// page that describes the organization, not on every page.
//
// Every fact here is hand-kept and duplicates something the Vault-backed
// site says in prose, so it does NOT update when a page is edited:
//   - the Guide prices mirror `/guides`
//   - the 5 Factors wording mirrors `/landing/EfficiencyIsDead`
//   - Lucas's title/education mirror `/landing/goodbuildingstory`
// Change it here whenever one of those changes there.
//
// TODO: add the other two founders (as `Person` nodes, listed under
// `founder`) once their own stories are on the site, and add the real
// social profiles (LinkedIn, Instagram, YouTube) to `sameAs`.

const ORIGIN = "https://nopal.build";
const ORG_ID = `${ORIGIN}/#org`;
const LUCAS_ID = `${ORIGIN}/#lucas`;

/** A Guide plan, billed monthly -- `unitCode: "MON"` is what says "per
 * month"; a bare `price` on the `Offer` would read as a one-off total. */
function monthlyGuideOffer(name: string, price: number) {
  return {
    "@type": "Offer",
    name,
    url: `${ORIGIN}/guides`,
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price,
      priceCurrency: "USD",
      unitCode: "MON",
      unitText: "month",
    },
  };
}

export const organizationJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "ProfessionalService",
      "@id": ORG_ID,
      name: "Nopal",
      legalName: "Nopal, LLC",
      url: ORIGIN,
      email: "human@nopal.build",
      description:
        "Nopal's Good Building Guides help homeowners, architects and builders " +
        "design and build healthy, low-carbon, durable, mold-resistant homes. " +
        "Guides work remotely alongside a client's own architect, builder or " +
        "engineer, using the 5 Factors of Good Building: comfort and health, " +
        "efficiency, longevity, social equity, and carbon.",
      areaServed: { "@type": "Country", name: "United States" },
      knowsAbout: [
        "healthy home design",
        "mold prevention in new construction",
        "building science",
        "embodied carbon",
        "vapor-variable membranes",
        "wood fiber insulation",
        "sheep's wool insulation",
        "balanced ventilation (ERV/HRV)",
        "Passive House",
        "hot-dry climate construction",
      ],
      founder: { "@id": LUCAS_ID },
      sameAs: ["https://github.com/nopal-build/nopal"],
      makesOffer: [
        monthlyGuideOffer("Light-Guide", 1499),
        monthlyGuideOffer("Just-a-Guide", 3000),
        monthlyGuideOffer("Deep-Guide", 6000),
      ],
    },
    {
      "@type": "Person",
      "@id": LUCAS_ID,
      name: "Lucas Johnson",
      jobTitle: "Chief Building Nerd",
      worksFor: { "@id": ORG_ID },
      url: `${ORIGIN}/landing/goodbuildingstory`,
      alumniOf: [
        { "@type": "CollegeOrUniversity", name: "University of California, Los Angeles" },
        {
          "@type": "CollegeOrUniversity",
          name: "Bren School of Environmental Science & Management, UC Santa Barbara",
        },
      ],
      knowsAbout: [
        "building science",
        "Passive House",
        "Living Building Challenge",
        "Net Zero Energy design",
      ],
    },
    {
      "@type": "WebSite",
      "@id": `${ORIGIN}/#site`,
      url: ORIGIN,
      name: "Nopal — Good Building",
      publisher: { "@id": ORG_ID },
    },
  ],
};
