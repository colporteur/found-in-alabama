// Run: npx tsx --test lib/rnr/religious.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { movedCategories, proposedSection, religiousCue } from "./religious";
import { generatorFlag } from "./religious";

test("religiousCue: things that code religious", () => {
  assert.equal(religiousCue("Vintage Noah's Ark Ceramic Cookie Jar"), "devotional");
  assert.equal(religiousCue("First Methodist Church Lineville Alabama Plate"), "church");
  assert.equal(religiousCue("Praying Hands Chalkware Wall Plaque"), "devotional");
  assert.equal(religiousCue("Last Supper Framed Print 1950s"), "Christ");
  assert.equal(religiousCue("Southern Baptist Convention 1962 Program"), "denomination");
  assert.equal(religiousCue("Sunday School Attendance Pin Lot"), "church");
  assert.equal(religiousCue("Vintage Rosary Beads Sterling"), "devotional");
  assert.equal(religiousCue("Holy Bible KJV Scofield"), "Bible");
  assert.equal(religiousCue("The Sunliters Vinyl LP Record Religious Gospel Sound of Birmingham"), "hymn");
  assert.equal(religiousCue("Saint Francis of Assisi Figurine Patron Saint of Animals"), "devotional");
  assert.equal(religiousCue("1947 St Bernard Church Pittsburgh PA Vintage Bulletin"), "church");
  assert.equal(religiousCue("Vintage Jesus Good Shepherd Handheld Funeral Fan"), "Christ");
});

test("religiousCue: things that don't", () => {
  assert.equal(religiousCue("Los Angeles Dodgers 1965 Yearbook"), null);
  assert.equal(religiousCue("Charlie's Angels Lunchbox 1978"), null);
  assert.equal(religiousCue("New Orleans Saints Pennant"), null);
  assert.equal(religiousCue("St. Louis World's Fair Postcard"), null);
  assert.equal(religiousCue("Christian Dior Scarf"), null);
  assert.equal(religiousCue("Pyrex Butterprint Mixing Bowl"), null);
  // Names and places that only sound religious.
  assert.equal(religiousCue("Lot of 8 Basketball Hall of Fame Star Cards Ewing Pippen Parish"), null);
  assert.equal(religiousCue("2021 Panini Football Rookie Lot Trey Sermon"), null);
  assert.equal(religiousCue("1941 Pittsburgh Booklet Cathedral of Learning"), null);
  assert.equal(religiousCue("Vintage Ink Blotter Saint Paul Mercury Indemnity Co"), null);
  assert.equal(religiousCue("1977 Simplicity 7933 Teen Boho Peasant Angel Sleeve Top Sewing Pattern"), null);
  assert.equal(religiousCue("Vintage Egyptian Revival Hand Painted Leather Wallet"), null);
  assert.equal(religiousCue("Methodist Hospital Dallas Texas Nurses Home Brochure"), null);
  assert.equal(religiousCue("Devil's Disciple: The Deadly Dr. H. H. Holmes"), null);
  // Postcards stay with The Ephemeral State.
  assert.equal(religiousCue("Vintage First Methodist Church Peoria Illinois Linen Postcard"), null);
  assert.equal(religiousCue("Antique RPPC Cartwright Church Brownstown Illinois"), null);
  assert.equal(religiousCue(""), null);
  assert.equal(religiousCue(null), null);
});

test("proposedSection: church cookbooks need both a cookbook and a church group", () => {
  assert.equal(proposedSection("Ashland Methodist Church Cookbook 1974 Alabama"), "church-cookbooks");
  assert.equal(proposedSection("WMU Favorite Recipes First Baptist Wedowee"), "church-cookbooks");
  assert.equal(proposedSection("St. Mary's Altar Guild Cook Book"), "church-cookbooks");
  assert.equal(proposedSection("Betty Crocker Cookbook 1969"), null);
  assert.equal(proposedSection("Junior League of Birmingham Recipes"), null);
});

test("proposedSection: hymnals, not recordings of hymns", () => {
  assert.equal(proposedSection("Cokesbury Worship Hymnal 1938"), "hymnals");
  assert.equal(proposedSection("Sacred Harp Denson Revision 1960"), "hymnals");
  assert.equal(proposedSection("Stamps-Baxter Gospel Songbook Shape Note"), "hymnals");
  assert.equal(proposedSection("Gospel Song Book Singing Convention 1947"), "hymnals");
  assert.equal(proposedSection("Tennessee Ernie Ford Hymns LP Vinyl Record"), null);
  assert.equal(proposedSection("Beatles Songbook Easy Piano"), null);
});

test("proposedSection: Bibles, not books about the Bible", () => {
  assert.equal(proposedSection("Holy Bible KJV Red Letter Leather"), "bibles");
  assert.equal(proposedSection("New Testament Pocket Gideons 1943"), "bibles");
  assert.equal(proposedSection("Egermeier's Bible Story Book"), null);
  assert.equal(proposedSection("Zippered Bible Cover Tooled Leather"), null);
  assert.equal(proposedSection("Vacation Bible School Certificate 1955"), null);
  assert.equal(proposedSection("The Bible on Cassette Tape Set"), null);
  assert.equal(proposedSection(null), null);
});

test("movedCategories: section first, most specific other shelf second", () => {
  // Religion + Sheet Music -> Hymnals + Sheet Music
  assert.deepEqual(movedCategories(["rel", "sheet"], "hym", "rel"), { cat1: "hym", cat2: "sheet" });
  assert.deepEqual(movedCategories(["sheet", "rel"], "hym", "rel"), { cat1: "hym", cat2: "sheet" });
  // Religion only -> Hymnals + Religion (still on the Religion shelf)
  assert.deepEqual(movedCategories(["rel", null], "hym", "rel"), { cat1: "hym", cat2: "rel" });
  // Cookbooks + Alabama -> Church Cookbooks + Alabama
  assert.deepEqual(movedCategories(["cook", "al"], "cc", "cook"), { cat1: "cc", cat2: "al" });
  // No categories at all
  assert.deepEqual(movedCategories([null, undefined], "hym", "rel"), { cat1: "hym", cat2: null });
  // Already in the section as second category
  assert.deepEqual(movedCategories(["rel", "hym"], "hym", "rel"), { cat1: "hym", cat2: "rel" });
});

test("generatorFlag: the writers' answer, with postcards left alone", () => {
  assert.equal(generatorFlag("1939 Radio and Revival Special Hymn Book", true), true);
  assert.equal(generatorFlag("Griswold No 8 Cast Iron Skillet", false), false);
  assert.equal(generatorFlag("Easter Postcard Religious Cross Calla Lilies", true), null);
  assert.equal(generatorFlag("RPPC First Baptist Church Anniston Alabama", true), null);
  assert.equal(generatorFlag("Easter Postcard Bunny", false), false);
  assert.equal(generatorFlag("Family Bible 1880", null), null);
  assert.equal(generatorFlag("Family Bible 1880", undefined), null);
});
