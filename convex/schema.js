import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
  // two players who found each other by a code
  rooms: defineTable({
    code: v.string(),
    hostKey: v.string(), // who knows the key is that player
    guestKey: v.optional(v.string()),
  }).index('by_code', ['code']),
  // how many rooms were opened in this minute (one row)
  counts: defineTable({ minute: v.number(), opened: v.number() }),
  // what the one side has to say to the other right now
  boxes: defineTable({
    room: v.id('rooms'),
    to: v.union(v.literal('host'), v.literal('guest')),
    body: v.string(),
  }).index('by_room', ['room', 'to']),
});
