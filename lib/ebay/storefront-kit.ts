// The eBay storefront kit: what goes where on the "Alabama Collects" store
// page. Pure data, shown by /admin/ebay/storefront. Decisions (Todd, Dec 19
// 2026): "alabamacollects" is the umbrella over Found in Alabama, The
// Ephemeral State and Revelry & Reverence; no website addresses anywhere
// (eBay's rules); no reorganizing of store categories.
//
// eBay has no API for these parts of a store, so each is uploaded or pasted
// in Seller Hub's store editor (ebay.com/sh/str/edit). Images live in
// /public/ebay-kit. The "where" lines were checked against the live editor
// on Dec 19, 2026, when the first draft of the store was staged there.

export const EDIT_STORE_URL = "https://www.ebay.com/sh/str/edit";

export const KIT_DIR = "/ebay-kit";

export const BILLBOARD_LINE =
  "Vintage paper · Records & media · Books · Religion · Alabama finds";

export const ABOUT_TEXT = `Alabama Collects is run by Todd Noren-Hentz in Lineville, Alabama. I'm a United Methodist pastor who spends his off hours at estate sales, auctions and thrift stores, and this store is where those finds end up.

You'll find three kinds of things here. Found in Alabama is our home-state shelf: Alabama books, photographs, postcards, and college and hometown pieces. The Ephemeral State is old paper from all fifty states: postcards, photographs, advertising, maps and more. Revelry & Reverence is records, CDs, movies, sheet music, hymnals, Bibles and theology.

Everything is described honestly, packed carefully, and shipped quickly. Follow the store or sign up for the newsletter to see new finds first.`;

export type KitImage = {
  file: string;
  /** Pixel size eBay asks for. */
  size: string;
  /** Store category the image goes with or clicks through to. */
  category?: string;
  brand?: "Found in Alabama" | "The Ephemeral State" | "Revelry & Reverence";
};

export type KitStep = {
  id: string;
  title: string;
  /** Where it goes, in eBay's words as best known. */
  where: string;
  note?: string;
  images?: KitImage[];
  /** Text to paste, when the step has any. */
  text?: string;
};

export const KIT_STEPS: KitStep[] = [
  {
    id: "billboard",
    title: "Billboard",
    where: "Edit store → pencil on the billboard → Replace",
    note: "The wide image across the top of the store.",
    images: [{ file: "ebay-billboard-1280x290.png", size: "1280 × 290" }],
  },
  {
    id: "logo",
    title: "Store logo",
    where: "Edit store → pencil on the round logo → Replace",
    note: "eBay crops the logo to a circle and shows it small, so this version keeps everything inside the circle. It may also be the image on newsletters (not yet confirmed).",
    images: [{ file: "ebay-store-logo-round-300x300.png", size: "300 × 300, round-safe" }],
  },
  {
    id: "about",
    title: "About text",
    where: "Edit store → Tell your story tab → About this store (1,000 characters at most)",
    note: "No website addresses, phone numbers or email addresses: eBay does not allow them here.",
    text: ABOUT_TEXT,
  },
  {
    id: "featured-categories",
    title: "Featured categories (six tiles)",
    where: "Edit store → Stage your store tab → Featured categories → Store categories",
    note: "eBay allows six. Pick each category from its list (a shelf inside another, like Religion under Books & Magazines, can be chosen), then press Add image above it and upload the tile.",
    images: [
      { file: "tile-tes-postcards-300x300.png", size: "300 × 300", category: "Postcards", brand: "The Ephemeral State" },
      { file: "tile-tes-paper-ephemera-300x300.png", size: "300 × 300", category: "Paper & Ephemera", brand: "The Ephemeral State" },
      { file: "tile-rnr-vinyl-records-300x300.png", size: "300 × 300", category: "Vinyl / Records", brand: "Revelry & Reverence" },
      { file: "tile-rnr-religion-300x300.png", size: "300 × 300", category: "Religion (under Books & Magazines)", brand: "Revelry & Reverence" },
      { file: "tile-fia-alabama-interest-300x300.png", size: "300 × 300", category: "Alabama Interest", brand: "Found in Alabama" },
      { file: "tile-fia-alabama-crimson-tide-300x300.png", size: "300 × 300", category: "Alabama Crimson Tide", brand: "Found in Alabama" },
    ],
  },
  {
    id: "banners",
    title: "Marketing banner (eBay allows one)",
    where: "Edit store → Stage your store tab → Use a marketing banner",
    note: "Only one banner shows at a time, with a title (30 characters) and a subtitle (40). Choose Store categories as the destination, pick the category, add the image, then Save banner. The Ephemeral State banner is the one staged; swap in another whenever you like.",
    images: [
      { file: "banner-fia-640x640.png", size: "640 × 640", category: "Alabama Interest", brand: "Found in Alabama" },
      { file: "banner-tes-640x640.png", size: "640 × 640", category: "Postcards", brand: "The Ephemeral State" },
      { file: "banner-rnr-640x640.png", size: "640 × 640", category: "Vinyl / Records", brand: "Revelry & Reverence" },
    ],
  },
  {
    id: "featured-listings",
    title: "Featured listings row",
    where: "Edit store → Stage your store tab → Feature your listings → Add row",
    note: "eBay's own \"Newly listed\" row counts Nifty recreates as new. A hand-picked row above it shows real new finds. The list at the bottom of this page leaves recreates out.",
  },
];

/** Extra images that are not a store step but belong to the kit. */
export const KIT_EXTRAS: KitImage[] = [
  { file: "three-logo-header-1200x300.png", size: "1200 × 300" },
  { file: "tes-mark-no-dotcom.png", size: "mark only" },
  { file: "ebay-store-logo-300x300.png", size: "300 × 300, square" },
];
