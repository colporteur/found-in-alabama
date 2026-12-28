// npx tsx --test lib/comms/todo-core.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { todoNotes, todoTitle } from "./todo-core";

const c = { id: "11111111-2222-4333-8444-555555555555", venue: "ebay", kind: "message", buyer: "somebuyer", title: "1970 McCall&apos;s 2531  Doll Pattern" };

test("titles start with the job and read cleanly", () => {
  assert.equal(todoTitle(c), "Reply to somebuyer: 1970 McCall's 2531 Doll Pattern");
  assert.equal(todoTitle({ ...c, kind: "offer" }), "Answer somebuyer's offer: 1970 McCall's 2531 Doll Pattern");
  assert.equal(todoTitle({ ...c, kind: "offer", buyer: null, title: null }), "Answer an offer");
  assert.equal(todoTitle({ ...c, kind: "buy_offer", buyer: "Pat", title: null }), "Answer Pat (We buy)");
  assert.equal(todoTitle({ ...c, kind: "ebay_notice", buyer: null, title: "Your listing was removed" }), "Look into: Your listing was removed");
  assert.equal(todoTitle({ ...c, kind: "comment", buyer: null, title: null }), "Reply to a buyer");
  assert.ok(todoTitle({ ...c, title: "x".repeat(900) }).length <= 200);
});

test("notes carry the question, the bin and the way back", () => {
  assert.equal(
    todoNotes(c, { venueName: "eBay", lastInbound: " Is this cut? ", bin: "NA1", listingUrl: "https://www.ebay.com/itm/1" }),
    "From the buyer (eBay):\nIs this cut?\n\nItem: 1970 McCall's 2531 Doll Pattern\nBin: NA1\nListing: https://www.ebay.com/itm/1\n\nConversation: https://www.foundinalabama.com/admin/inbox/11111111-2222-4333-8444-555555555555"
  );
  const bare = todoNotes({ ...c, kind: "other", title: null }, { venueName: "Mercari", lastInbound: null, bin: null, listingUrl: null });
  assert.equal(bare, `From Mercari.\n\nConversation: https://www.foundinalabama.com/admin/inbox/${c.id}`);
});
