// Run: npx tsx --test lib/rnr/religious.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { proposedSection, religiousCue } from "./religious";

test("religiousCue: things that code religious", () => {
  assert.equal(religiousCue("Vintage Noah's Ark Ceramic Cookie Jar"), "devotional");
  assert.equal(religiousCue("First Methodist Church Lineville Alabama Plate"), "church");
  assert.equal(religiousCue("Praying Hands Chalkware Wall Plaque"), "devotional");
  assert.equal(religiousCue("Last Supper Framed Print 1950s"), "Christ");
  assert.equal(religiousCue("Southern Baptist Convention 1962 Program"), "denomination");
  assert.equal(religiousCue("Sunday School Attendance Pin Lot"), "church");
  assert.equal(religiousCue("Vintage Rosary Beads Sterling"), "devotional");
  assert.equal(religiousCue("Holy Bible KJV Scofield"), "Bible");
});

test("religiousCue: things that don't", () => {
  assert.equal(religiousCue("Los Angeles Dodgers 1965 Yearbook"), null);
  assert.equal(religiousCue("Charlie's Angels Lunchbox 1978"), null);
  assert.equal(religiousCue("New Orleans Saints Pennant"), null);
  assert.equal(religiousCue("St. Louis World's Fair Postcard"), null);
  assert.equal(religiousCue("Christian Dior Scarf"), null);
  assert.equal(religiousCue("Pyrex Butterprint Mixing Bowl"), null);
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
