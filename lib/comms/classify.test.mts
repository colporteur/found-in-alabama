// Run: npx tsx --test lib/comms/classify.test.mts
//
// Subjects are the real wording of notifications sampled Nov 2026; every
// handle, title, id and amount is INVENTED. This repo is public — never
// paste a real buyer's details here.
import test from "node:test";
import assert from "node:assert/strict";
import { classifyNotification as c } from "./classify";

const k = (from: string, subject: string, text = "") => c({ from, subject, text })!;

test("ebay: member message carries buyer, title and item id", () => {
  const r = k("buyer1_abc123@members.ebay.com", "buyer_one sent a message about Vintage 1965 Desk Planner VG #128000000001");
  assert.deepEqual([r.kind, r.attention, r.username, r.title, r.refId, r.refType], ["message", true, "buyer_one", "Vintage 1965 Desk Planner VG", "128000000001", "item"]);
  assert.equal(k("x@members.ebay.com", "buyer_two has sent a message").username, "buyer_two");
});

test("ebay: cases open attention, updates do not", () => {
  assert.deepEqual([k("ebay@ebay.com", "You've got a new return request 5330000001").kind, k("ebay@ebay.com", "You’ve got a new return request 5330000001").refType], ["case", "return"]);
  const inr = k("ebay@ebay.com", "Your buyer opened an item not received request: Request 5390000001");
  assert.deepEqual([inr.kind, inr.refType, inr.refId, inr.attention], ["case", "inr", "5390000001", true]);
  const rem = k("ebay@ebay.com", "Reminder, please resolve this item not received request by Nov 20, 2026: Request 5390000002");
  assert.deepEqual([rem.kind, rem.deadlineText, rem.refId], ["case", "Nov 20, 2026", "5390000002"]);
  for (const s of ["Return 5330000001: Return approved", "Return 5330000001: Refund issued", "This return is complete: Return 5330000001", "Case # 5390000003 This case has been closed.", "Hang tight, we're processing your refund request"]) {
    const r = k("ebay@ebay.com", s);
    assert.equal(r.kind, "case_update", s);
    assert.equal(r.attention, false, s);
  }
  assert.equal(k("ebay@ebay.com", "Your funds are on hold due to a case").kind, "warning");
  assert.equal(k("ebay@ebay.com", "Offer expired for Vintage Thing...").kind, "offer_ended");
  assert.equal(k("ebay@ebay.com", "Your item sold! Ship it now").attention, false);
});

test("mercari: chats, offers and the noise around them", () => {
  const chat = k("no-reply@hello.us.mercari.com", "You’ve got a chat message for Some DVD Lot Sealed.", "Chat message for Some DVD Lot Sealed. Profile image pat_example <q>is this still available</q>");
  assert.deepEqual([chat.kind, chat.title, chat.username, chat.attention], ["message", "Some DVD Lot Sealed", "pat_example", true]);
  assert.equal(k("no-reply@hello.us.mercari.com", "Please respond to your chat about Some DVD Lot Sealed.").kind, "message");
  assert.equal(k("no-reply@hello.us.mercari.com", "You've received an offer for Old Postcard.").kind, "offer");
  const rem = k("no-reply@hello.us.mercari.com", "Accept or counter $1,016.50 for Lot of 7 Pencils, Pens, ends in 12 hours.");
  assert.deepEqual([rem.kind, rem.amount, rem.title, rem.expiresInHours, rem.attention], ["offer_reminder", 1016.5, "Lot of 7 Pencils, Pens", 12, false]);
  for (const [s, kind] of [["Your package has arrived: X", "shipment_status"], ["Your item is on its way: X", "shipment_status"], ["You've been rated: X", "feedback"], ["You've been paid: X", "payout"], ["You've made a sale: X", "sale"], ["Your $1.00 balance is calling! Spend or withdraw now!", "marketing"]] as const) {
    const r = k("no-reply@alerts.us.mercari.com", s);
    assert.deepEqual([r.kind, r.attention], [kind, false], s);
  }
  assert.equal(k("no-reply@alerts.us.mercari.com", "Your package required a cost adjustment.").attention, true);
});

test("poshmark: messages have no text but do have who and which order", () => {
  const m = k("support@poshmark.com", "New message from @pat_example", "Order Number 0123456789abcdef01234567 Hi Todd, @pat_example has sent you a message");
  assert.deepEqual([m.kind, m.username, m.refId, m.refType], ["message", "pat_example", "0123456789abcdef01234567", "order"]);
  const cm = k("info@poshmark.com", "@pat_example left you a comment on BRAND Women's Gray Pants Size 18‎ Stretch Waist");
  assert.deepEqual([cm.kind, cm.title, cm.attention], ["comment", "BRAND Women's Gray Pants Size 18 Stretch Waist", true]);
  const o = k("info@poshmark.com", "New buyer counteroffer on Old Postcard‎ from @pat_example", "Listing Price $15 New Offer $10 Your Earnings $7.05");
  assert.deepEqual([o.kind, o.amount, o.username, o.title], ["offer", 10, "pat_example", "Old Postcard"]);
  for (const [f, s, kind] of [
    ["info@poshmark.com", "Todd, your closet has 3 new comments and 218 likes", "digest"],
    ["info@poshmark.com", "Todd, your closet has 74 new likes", "digest"],
    ["info@poshmark.com", "Bomber & Varsity Jackets", "marketing"],
    ["support@poshmark.com", "Review your inactive listings", "marketing"],
    ["support@poshmark.com", 'Reminder to ship your Poshmark order: "X"', "ship_reminder"],
    ["orders@poshmark.com", '"X" just sold to @pat_example on Poshmark!', "sale"],
  ] as const) {
    const r = k(f, s);
    assert.deepEqual([r.kind, r.attention], [kind, false], s);
  }
  const w = k("support@poshmark.com", 'Your Poshmark listing "Baby Pajamas 3M New", has been removed per Trademark regulations');
  assert.deepEqual([w.kind, w.title, w.attention], ["warning", "Baby Pajamas 3M New", true]);
  assert.equal(k("support@poshmark.com", "Something new from support").attention, true);
  const shipped = k("support@poshmark.com", "Thank you for shipping Vintage Airline Postcard Oversized");
  assert.deepEqual([shipped.kind, shipped.attention, shipped.title], ["shipment_status", false, "Vintage Airline Postcard Oversized"]);
  assert.equal(k("orders@poshmark.com", "Your order has been delivered").attention, false);
});

test("depop: offers in, ship nags out", () => {
  const o = k("account@alerts.depop.com", "@pat_example made you an offer", "@pat_example just made you an offer of $13.10 Product Image You have 24 hours to accept, counter or decline.");
  assert.deepEqual([o.kind, o.username, o.amount, o.expiresInHours, o.attention], ["offer", "pat_example", 13.1, 24, true]);
  assert.equal(k("account@alerts.depop.com", "@pat_example has sent you a counter offer").kind, "offer");
  for (const s of ["3 days left to ship!", "Ship today to avoid cancellation", "Last chance to ship before your sale is canceled!", "Don't forget to ship", "Your buyer is waiting — ship today", "It's time to ship", "You still need to ship"]) {
    const r = k("you@alerts.depop.com", s);
    assert.deepEqual([r.kind, r.attention], ["ship_reminder", false], s);
  }
  assert.equal(k("you@alerts.depop.com", "Your sale to @pat_example was delivered").kind, "shipment_status");
  assert.equal(k("sold@alerts.depop.com", "Your USPS shipping label and sale confirmation for @pat_example.").kind, "sale");
  assert.equal(k("noreply@alerts.depop.com", "We've removed your listing").attention, true);
});

test("hip, whatnot and strangers", () => {
  assert.deepEqual([k("admin@hippostcard.com", "New Offer on 1964 Some Program...").kind, k("admin@hippostcard.com", "New Offer on 1964 Some Program...").title], ["offer", "1964 Some Program"]);
  assert.equal(k("newsletter@hippostcard.com", "Christmas Postcards Are Here").attention, false);
  assert.equal(k("admin@hippostcard.com", "Sale Notification - ID: #100000").kind, "sale");
  assert.equal(k("updates@mail.whatnot.com", "0% Commission is Here!").attention, false);
  assert.equal(k("orders@whatnot.com", "Your X got sold! Get ready to ship it.").kind, "sale");
  assert.equal(c({ from: "someone@example.com", subject: "hello" }), null);
  assert.equal(c({ from: "phish@ebay.com.example.net", subject: "x sent a message about y" }), null);
});

test("junk: mercari promotions stay out, anything that may matter stays in", () => {
  const hello = "no-reply@hello.us.mercari.com";
  for (const s of [
    "You’ve got CREDITS*, why not spend them!", "Happy shopping! You’ve got $10 in credits*", "pat_example, your weekly shop stats are in 📊",
    "It’s time to turn “just browsing” into “just sold” 💰", '34% price drop on "Some Lunch Box...". Now $26.53.', "Don’t miss out: Free shipping $50+* ends soon.",
    "Give your listings a last-minute holiday refresh 🎄🎁🎅", "Meet Shipping Protection Plus+ †", "USPS Media Mail now goes up to 5 lb on eligible Mercari listings.", "📣 Final day of Green Friday 30% off† #Drops!",
  ]) assert.deepEqual([k(hello, s).kind, k(hello, s).attention], ["promo", false], s);
  // Wording not seen yet, from the same sender: keep it in front of Todd.
  for (const s of ["You have a new message from a buyer", "A buyer asked a question", "Your buyer requested a return", "Your listing was removed", "Your order was canceled", "Action needed: confirm your details"])
    assert.equal(k(hello, s).attention, true, s);
  assert.equal(k("no-reply@alerts.us.mercari.com", "Your direct deposit is being processed!").kind, "payout");
  // Security and unknown alerts are not promotions.
  assert.equal(k("no-reply@alerts.us.mercari.com", "New sign-in to your account.").attention, true);
  assert.equal(k("no-reply@alerts.us.mercari.com", "Something new").attention, true);
});

test("junk: poshmark five-star ratings and labels", () => {
  const f = "orders@poshmark.com";
  assert.deepEqual([k(f, "@pat_example gave you a 5-star rating").kind, k(f, "@pat_example gave you a 5-star rating").username], ["feedback", "pat_example"]);
  assert.equal(k(f, "Shipping label for Poshmark sale Old Postcard").attention, false);
  for (const s of ["@pat_example gave you a 2-star rating", "Order Canceled: Please do not ship Old Postcard", "Delivery Update: Old Postcard"]) assert.equal(k(f, s).attention, true, s);
});

test("junk: hip sales and account phishing, never a real buyer", () => {
  const f = "admin@hippostcard.com";
  assert.equal(k(f, "💰 New sale: order #900001").kind, "sale");
  const phish = "New message from member_x Dear User, Your account has been temporarily suspended due to an update to our security policy. You need to update your information by following the link below (copy this form into your browser): example.invalid/1";
  assert.deepEqual([k(f, "💬 New message: Important Message!", phish).kind, k(f, "💬 New message: Important Message!", phish).attention], ["spam", false]);
  for (const text of ["I believe you have the wrong address. Please send to my new one and confirm.", "My account was locked yesterday, sorry for the late payment.", "Important! Please update your information on this listing, the date is wrong.", ""])
    assert.equal(k(f, "💬 New message: Important Message!", text).attention, true, text);
  assert.equal(k(f, "💬 New offer on Old Program...: $2.25").attention, true);
});
