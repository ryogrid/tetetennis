# A match against another person

The wish: one player waits and gets a code, tells it to somebody, that person enters it, and the two play each other. The
game stays a static site on GitHub Pages. Convex is the service in between.

## 1. The shape of it

```
 browser A                                                   browser B
 game logic (MoonBit)                                        game logic (MoonBit)
   | messages                                                  |
 src/net/link.js  <======= direct (WebRTC data channel) =====> src/net/link.js
   |                                                           |
   +-------> Convex: one room, one box for each side <---------+
             code, handshake, and the match if nothing direct works
```

- **Convex** (`convex/rooms.js`) turns a code into a room. Each side has one box in it that the other side reads.
- **The direct connection** (`src/net/peer.js`) is made as soon as both are in the room. During the match nothing goes through
  Convex, which is faster and uses next to nothing of its free quota.
- **If no direct connection can be made**, or it is lost on the way, the match goes through the boxes.

The Convex component linked in the request (convex-livekit) is for voice and video calls and needs a second service. Plain Convex
is enough for messages.

## 2. How two computers play one match

A tennis ball gives time. In 973 shots between two CPU players half of the answers came 1.1 s after the shot or later, and only 5 % came in
less than 0.73 s. Messages take 0.01 to 0.2 s. So nothing has to be predicted or taken back:

1. **Both computers play the whole match**, each with its own player at the near end. The other player takes the place of the
   CPU. What comes from the other computer is turned round: `x, z -> -x, -z`.
2. **A shot is sent when it is hit**: place, speed and spin of the ball. The flight follows from that alone, and it is the same on both
   computers to the last bit, because the simulation takes the same steps everywhere.
3. **The receiver sees the ball fly at normal speed.** It starts late by one trip of a message, and that costs nothing.
4. **The hitter sees the ball lose one round trip on its way**, evenly. A ball that takes 1 s is shown over 1.05 s on a line with a round trip of
   50 ms. The answer then comes when the ball is over there, and the other player, who is also seen late, is next to it.
5. **The side that the ball flies to is the judge.** Only that player can still change what happens, so only that computer knows. It says
   *fault, let, out, short* or *past*, and the hitter's screen lets the ball fly on until then. Both add the point by the same rules.

No side can disagree with the other about whether a ball was reached, and no ball is ever taken back.

### Messages

| Kind | When | Holds |
| --- | --- | --- |
| `ready` | the players stand for a serve | number of the serve, the score |
| `toss`, `serve` | the server tosses, hits | place; the ball |
| `swing`, `dive` | a stroke or a dive begins | for the picture of the other player |
| `shot` | a ball is hit back | the ball, how good the contact was (sound) |
| `call` | the point, or the serve, is over | what became of the ball |
| `place` | at every turn or stop, and every 0.1 s on the run | place and speed of the player |
| `pause`, `go`, `again`, `bye` | | |

- Every message but `pause`, `go`, `again` and `bye` holds the number of the serve, and shots and calls the number of the shot. What does not fit is dropped.
- The server can only toss once the other side is `ready`. So a pause, a replay or a slow computer on one side makes the other one wait.
- `ready` also brings the score. If the two should ever differ, the match ends with a message instead of going on wrongly.

### What is different from a match against the CPU

- No slow motion when a ball comes close (part of **Assist**): it would stop one clock and not the other. The other aids stay, for each player as set.
- A pause stops both sides.
- The server of the first game is drawn by lot, and a rematch is opened by the other one.
- The one who makes the code chooses the number of games. Each player keeps their own hand, view and assist.

## 3. The line

`src/net/link.js` does not care which way a packet goes. Each packet holds **every message that the other side has not confirmed yet**, and the
latest place of the player. So a lost packet, a changed order or a change from the direct way to Convex and back loses nothing and doubles nothing.

- The data channel is unordered and never repeats by itself: a late packet must not hold up the next one.
- On Convex a box holds only the last packet. That is enough for the same reason. At most four packets a second go out for places, shots go out at once.
- The round trip is measured with every packet.
- 2.5 s of silence on the direct way: Convex takes over, and the host tries to connect again, up to four times in all.
- 3.5 s of silence altogether (12 s on Convex): the match stands still and both see why. After 3 minutes it is over.

## 4. The rooms

- Codes have 6 characters out of 31 (no `0 O 1 I L`), 887 million in all. One is good for 30 minutes or until somebody has used it.
- Each side makes a random key and shows it with every call. Without it a room cannot be read, written or closed. The key never leaves
  the room.
- At most 60 rooms a minute are opened, by everybody together, so the tables stay small. It is no protection of the quota: a refused call counts too, and
  anybody who knows the address of the deployment can make calls. On the free plan the worst outcome is that online matches stop until the next month.
- A room is cleared when a player leaves, and otherwise after 30 minutes (unused) or about six hours.
- There are no accounts and no names, and nothing of a match is kept.

**What the players can see of each other:** with a direct connection each browser learns the IP address of the other one. The screen says
so. STUN servers of Google and Cloudflare tell each browser its own address; no part of the match goes there.

**Trust:** the computers believe each other. Somebody who changes the game in their browser can cheat. That is fine for people who gave each
other a code, and would not be for a ranking.

## 5. Quota

Counted with the simulated players of `npm run online:check`: Convex's free plan has 1,000,000 function calls a month.

| | Calls for 10 minutes of play |
| --- | --- |
| Direct | about 20, for the code and the handshake |
| All through Convex | about 6,500 |

## 6. Setting it up

The game is built without the online mode unless it knows a Convex deployment (`VITE_CONVEX_URL`), so forks and local builds work as before.
The README says how to set it up.

`npx convex deploy` in `deploy-pages.yml` sends the functions in `convex/` to the deployment and builds the site with its address. Its key is a repository
secret. The address is public, like the site.

## 7. Checks

`npm run online:check` plays whole matches between two copies of the logic layer over a simulated network and compares every point, the statistics and
the result of the two sides: near (round trip 25 ms), far (170 ms, 3 % loss), bad (300 ms, 10 % loss), Convex only, the direct way lost during a rally, all
lines down for 15 s, pauses on both sides, a computer with 24 pictures a second, a rematch, and
a player who leaves the moment the match is won.

Results (24 matches): no difference between the two sides. The place of the ball when the answer comes, against where the hitter's screen
showed it: 0.2 to 0.4 m apart in the middle case. The picture goes over to the new path within a tenth of a second.

Also done: `convex/rooms.js` against `convex-test`, and two Chromium windows on one machine, which met by a code and played over a real data channel. CPU matches are the same as before to
the last digit.

The check also runs in CI, on what the current compiler makes: an `Array` that crossed to JavaScript as an object of the compiler's own once cost
every message its place on the line, and only there. Lists cross as `FixedArray`.

Not done: a match over a real Convex deployment, and one between two different networks.
