import { test } from "node:test";
import assert from "node:assert";
import { total, label } from "../src/orders.mjs";
import { displayName, initials } from "../src/users.mjs";

test("total applies tax", () => {
  assert.equal(total([{ name: "a", price: 100, qty: 2 }]), 236);
});
test("label formats id", () => assert.equal(label({ id: 7 }), "ORDER-7"));
test("displayName trims", () => assert.equal(displayName({ id: 1, name: "  Ada " }), "Ada"));
test("initials", () => assert.equal(initials({ name: "Ada Lovelace" }), "AL"));
