// The meeting place on Convex (convex/rooms.js).
import { ConvexClient } from 'convex/browser';

export function createRelay(url) {
  const client = new ConvexClient(url, { unsavedChangesWarning: false });
  return {
    open: (key) => client.mutation('rooms:open', { key }),
    join: (code, key) => client.mutation('rooms:join', { code, key }),
    /** onView(null) = the room is gone. */
    watch: (room, key, onView) => client.onUpdate('rooms:view', { room, key }, onView),
    put: (room, key, body) => client.mutation('rooms:put', { room, key, body }),
    leave: (room, key) => client.mutation('rooms:leave', { room, key }),
    close: () => client.close(),
  };
}
