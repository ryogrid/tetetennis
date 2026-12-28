// The meeting place of an online match (design_docs/online-match.md). One player opens a
// room and gets a code, the other one enters it. Each side then has one box that the other
// side reads. The boxes carry the handshake of the direct connection, and the whole match
// where no direct connection can be made.
//
// The functions are written with the generic builders, so no generated code is needed.
import {
  internalMutationGeneric, makeFunctionReference, mutationGeneric, queryGeneric,
} from 'convex/server';
import { v } from 'convex/values';

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // none that look alike
const CODE_LENGTH = 6;
const MINUTE = 60_000;
const WAIT = 30 * MINUTE; // a code nobody has used is good for this long
const LIFE = 6 * 60 * MINUTE; // the longest match
const BUSY = 60; // rooms opened per minute, by everybody together
const MAX_BODY = 32_000;

const sweepRef = makeFunctionReference('rooms:sweep');

const newCode = () => Array.from(
  { length: CODE_LENGTH }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)],
).join('');

const byCode = (ctx, code) => ctx.db
  .query('rooms').withIndex('by_code', (q) => q.eq('code', code)).first();

const boxFor = (ctx, room, to) => ctx.db
  .query('boxes').withIndex('by_room', (q) => q.eq('room', room).eq('to', to)).first();

/** 'host', 'guest' or '' for whoever holds this key. */
function sideOf(room, key) {
  if (!room) return '';
  if (room.hostKey === key) return 'host';
  return room.guestKey === key ? 'guest' : '';
}

const goodKey = (key) => key.length >= 16 && key.length <= 64;

async function clear(ctx, room) {
  for (const to of ['host', 'guest']) {
    const box = await boxFor(ctx, room, to);
    if (box) await ctx.db.delete(box._id);
  }
  await ctx.db.delete(room);
}

/** Open a room: { room, code }, or { error: 'busy' }. */
export const open = mutationGeneric({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    if (!goodKey(key)) return { error: 'key' };
    const minute = Math.floor(Date.now() / MINUTE);
    const count = await ctx.db.query('counts').first();
    const opened = count && count.minute === minute ? count.opened : 0;
    if (opened >= BUSY) return { error: 'busy' };
    if (count) await ctx.db.patch(count._id, { minute, opened: opened + 1 });
    else await ctx.db.insert('counts', { minute, opened: 1 });
    let code = newCode();
    while (await byCode(ctx, code)) code = newCode();
    const room = await ctx.db.insert('rooms', { code, hostKey: key });
    for (const to of ['host', 'guest']) await ctx.db.insert('boxes', { room, to, body: '' });
    await ctx.scheduler.runAfter(WAIT, sweepRef, { room });
    return { room, code };
  },
});

/** Come in with a code: { room }, or { error: 'none' | 'full' }. */
export const join = mutationGeneric({
  args: { code: v.string(), key: v.string() },
  handler: async (ctx, { code, key }) => {
    if (!goodKey(key)) return { error: 'key' };
    const room = await byCode(ctx, code);
    if (!room) return { error: 'none' };
    if (room.guestKey === undefined && room.hostKey !== key) {
      await ctx.db.patch(room._id, { guestKey: key });
    } else if (room.guestKey !== key) {
      return { error: 'full' };
    }
    return { room: room._id };
  },
});

/** What a player sees of the room: has the other one come, and what do they say. */
export const view = queryGeneric({
  args: { room: v.id('rooms'), key: v.string() },
  handler: async (ctx, { room, key }) => {
    const r = await ctx.db.get(room);
    const side = sideOf(r, key);
    if (!side) return null;
    const box = await boxFor(ctx, room, side);
    return { met: r.guestKey !== undefined, body: box ? box.body : '' };
  },
});

/** Say this to the other side, in place of what was said before. */
export const put = mutationGeneric({
  args: { room: v.id('rooms'), key: v.string(), body: v.string() },
  handler: async (ctx, { room, key, body }) => {
    const side = sideOf(await ctx.db.get(room), key);
    if (!side || body.length > MAX_BODY) return false;
    const box = await boxFor(ctx, room, side === 'host' ? 'guest' : 'host');
    await ctx.db.patch(box._id, { body });
    return true;
  },
});

export const leave = mutationGeneric({
  args: { room: v.id('rooms'), key: v.string() },
  handler: async (ctx, { room, key }) => {
    if (sideOf(await ctx.db.get(room), key)) await clear(ctx, room);
  },
});

/** Clears a room that was left open: a code nobody used, later a match long over. */
export const sweep = internalMutationGeneric({
  args: { room: v.id('rooms') },
  handler: async (ctx, { room }) => {
    const r = await ctx.db.get(room);
    if (!r) return;
    if (r.guestKey !== undefined && Date.now() - r._creationTime < LIFE) {
      await ctx.scheduler.runAfter(LIFE, sweepRef, { room });
    } else {
      await clear(ctx, room);
    }
  },
});
