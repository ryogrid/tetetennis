// A match against a person on another computer (design_docs/online-match.md).
//
// Both computers play the whole match. On each of them the player sits at this end
// (side P) and the other one is side C, in the place of the CPU: a message of the
// other computer is turned round (x, z -> -x, -z) as it comes in. The flight of a ball
// follows from the shot alone, so the shot is all that is sent. The computer of the
// player whom the ball flies to says what became of it, because nobody else can hit it.

///|
struct Online {
  first : Bool // this side serves first
  games : Int
  foe_left : Bool
  inbox : Array[(String, String, Array[Double])]
  mut serve_no : Int // serves so far, repeated ones too; both sides count alike
  mut shot_no : Int // shots since that serve was due
  mut foe_ready : Int // the serve that the other side is ready for
  mut foe_score : Double // the score as the other side has it
  mut foe_paused : Bool
  mut held : Bool // the line is down for the moment
  mut again : Bool // a rematch is wanted, here
  mut foe_again : Bool // and there
  mut note : String
  // the other player, as last heard of
  mut foe_x : Double
  mut foe_z : Double
  mut foe_vx : Double
  mut foe_vz : Double
  mut foe_age : Double
  // this player, as last told
  mut told_x : Double
  mut told_z : Double
  mut told_vx : Double
  mut told_vz : Double
  mut told_age : Double
  // the ball on its way to the other side is shown late (see `hold_back`)
  mut debt : Double // seconds it still has to lose
  mut rate : Double // how fast its clock runs meanwhile
  mut share : Double // of a step, already due
  // where the ball was drawn, less where it is; it fades
  mut off_x : Double
  mut off_y : Double
  mut off_z : Double
}

///|
fn new_online(first : Bool, games : Int, foe_left : Bool) -> Online {
  {
    first,
    games,
    foe_left,
    inbox: [],
    serve_no: 0,
    shot_no: 0,
    foe_ready: 0,
    foe_score: 0.0,
    foe_paused: false,
    held: false,
    again: false,
    foe_again: false,
    note: "",
    foe_x: 0.0,
    foe_z: 0.0,
    foe_vx: 0.0,
    foe_vz: 0.0,
    foe_age: 0.0,
    told_x: 0.0,
    told_z: 0.0,
    told_vx: 0.0,
    told_vz: 0.0,
    told_age: 0.0,
    debt: 0.0,
    rate: 1.0,
    share: 0.0,
    off_x: 0.0,
    off_y: 0.0,
    off_z: 0.0,
  }
}

///|
let max_inbox : Int = 200 // messages while the match stands still; it takes a handful

///|
let max_lag : Double = 0.6 // a slower line than this is not made up for (s)

///|
let min_rate : Double = 0.5 // the ball is never shown slower than this

///|
let foe_guess : Double = 0.25 // the other player is taken to run on for this long (s)

///|
let foe_catch_up : Double = 0.07 // time in which a wrong guess is put right (s)

///|
let ball_catch_up : Double = 0.06

// ---------------- what became of a ball ----------------

///|
enum Call {
  Fault
  Let
  Out
  Past // it was good, and nobody got it
  Short // it came down on the hitter's own side
}

///|
fn call_code(c : Call) -> Double {
  match c {
    Fault => 0.0
    Let => 1.0
    Out => 2.0
    Past => 3.0
    Short => 4.0
  }
}

///|
fn call_of(code : Double) -> Call? {
  match code.to_int() {
    0 => Some(Fault)
    1 => Some(Let)
    2 => Some(Out)
    3 => Some(Past)
    4 => Some(Short)
    _ => None
  }
}

///|
/// The ball in play is over. In an online match only the side that it flew to may say
/// so; the hitter's own screen lets it fly on until word comes.
fn Game::call(self : Game, ms : MatchState, c : Call) -> Unit {
  match self.online {
    Some(o) => {
      if ms.last_hit_by == Some(@rules.P) {
        return
      }
      self.tell("call", "", [o.serve_no.to_double(), o.shot_no.to_double(), call_code(c)])
    }
    None => ()
  }
  self.decide(ms, c)
}

///|
fn Game::decide(self : Game, ms : MatchState, c : Call) -> Unit {
  match c {
    Fault => self.fault(ms)
    Let => self.let_serve(ms)
    Out => self.ball_out(ms)
    Past => self.ball_past(ms)
    Short =>
      match ms.last_hit_by {
        Some(side) => {
          self.record_error(ms, side) // unforced error by the hitter
          self.point_end(ms, @rules.other(side), "")
        }
        None => ()
      }
  }
}

// ---------------- telling ----------------

///|
fn Game::tell(self : Game, kind : String, text : String, data : Array[Double]) -> Unit {
  if self.online is Some(_) {
    @ffi.host_online_send(self.host, kind, text, FixedArray::from_array(data))
  }
}

///|
/// One's own games and points, and the other side's, in one number.
fn score_code(ms : MatchState, own : @rules.Side) -> Double {
  let p = ms.m.games_p * 100 + ms.m.points_p
  let c = ms.m.games_c * 100 + ms.m.points_c
  let (a, b) = if own == @rules.P { (p, c) } else { (c, p) }
  (a * 10000 + b).to_double()
}

///|
/// The players stand ready for a serve. The server waits until the other side does too.
fn Game::online_ready(self : Game, ms : MatchState) -> Unit {
  match self.online {
    Some(o) => {
      o.serve_no = o.serve_no + 1
      o.shot_no = 0
      o.debt = 0.0
      o.foe_x = ms.cpu.pos_x
      o.foe_z = ms.cpu.pos_z
      o.foe_vx = 0.0
      o.foe_vz = 0.0
      o.told_age = 1.0 // tell the new place at once
      self.tell("ready", "", [o.serve_no.to_double(), score_code(ms, @rules.P)])
    }
    None => ()
  }
}

///|
fn Game::may_toss(self : Game) -> Bool {
  match self.online {
    Some(o) => o.foe_ready >= o.serve_no
    None => true
  }
}

///|
fn Game::tell_toss(self : Game, ms : MatchState, kind : @shots.ServeType) -> Unit {
  match self.online {
    Some(o) =>
      self.tell("toss", serve_flash_str(kind), [o.serve_no.to_double(), ms.human.pos_x])
    None => ()
  }
}

///|
fn serve_of(s : String) -> @shots.ServeType? {
  match s {
    "topspin" => Some(ServeKick)
    "slice" => Some(ServeSlice)
    "flat" => Some(ServeFlat)
    _ => None
  }
}

///|
/// This player has hit the ball: a "serve" or a "shot", with what the other screen needs
/// besides the ball itself.
fn Game::tell_shot(
  self : Game,
  ms : MatchState,
  kind : String,
  text : String,
  more : Array[Double],
) -> Unit {
  match self.online {
    Some(o) => {
      o.shot_no = o.shot_no + 1
      let b = ms.ball
      let data = [
        o.serve_no.to_double(), o.shot_no.to_double(), b.px, b.py, b.pz, b.vx, b.vy, b.vz,
        b.sx, b.sy, b.sz,
      ]
      for v in more {
        data.push(v)
      }
      self.tell(kind, text, data)
      o.hold_back(ms, @ffi.host_online_rtt(self.host))
    }
    None => ()
  }
}

///|
fn bit(b : Bool) -> Double {
  if b { 1.0 } else { 0.0 }
}

///|
fn Game::tell_swing(
  self : Game,
  ty : @shots.ShotType,
  fh : Bool,
  motion : String,
) -> Unit {
  match self.online {
    Some(o) => self.tell("swing", shot_type_str(ty) + " " + motion, [o.serve_no.to_double(), bit(fh)])
    None => ()
  }
}

///|
fn Game::tell_dive(self : Game, ms : MatchState, d : @shots.Dive, ty : @shots.ShotType) -> Unit {
  match self.online {
    Some(o) =>
      self.tell("dive", shot_type_str(ty), [
        o.serve_no.to_double(), ms.human.pos_x, ms.human.pos_z, d.dx, d.dz, d.x, d.y, d.z,
        d.t, d.len, d.q,
      ])
    None => ()
  }
}

///|
/// Where this player is: at every turn and stop, and now and then in between.
fn Game::tell_place(self : Game, ms : MatchState, o : Online, dt : Double) -> Unit {
  let p = ms.human
  o.told_age = o.told_age + dt
  if p.diving() {
    return // the dive itself was told
  }
  let turned = @vec.hypot2(p.vel_x - o.told_vx, p.vel_z - o.told_vz) > 0.1
  let moved = @vec.hypot2(p.pos_x - o.told_x, p.pos_z - o.told_z) > 0.02
  if (turned && o.told_age >= 0.033) || (moved && o.told_age >= 0.1) || o.told_age >= 1.0 {
    o.told_x = p.pos_x
    o.told_z = p.pos_z
    o.told_vx = p.vel_x
    o.told_vz = p.vel_z
    o.told_age = 0.0
    self.tell("place", "", [o.serve_no.to_double(), p.pos_x, p.pos_z, p.vel_x, p.vel_z])
  }
}

// ---------------- the ball on its way over ----------------

///|
/// The answer to a shot can only be here one round trip (`rtt`) after the ball got there
/// on this screen. So the ball loses that time on its way, evenly, and is over there when
/// the answer comes. The other player is seen late by the same time, so the two fit.
fn Online::hold_back(self : Online, ms : MatchState, rtt : Double) -> Unit {
  let b = ms.ball
  let gap = @vec.dabs(ms.cpu.pos_z - b.pz)
  // the air and the bounce take about a quarter of the pace off
  let flight = @vec.clampd(1.25 * gap / @vec.dmax(5.0, @vec.dabs(b.vz)), 0.4, 2.0)
  let lag = @vec.clampd(rtt, 0.0, max_lag)
  self.debt = lag
  self.rate = @vec.dmax(min_rate, flight / (flight + lag))
  self.share = 0.0
}

///|
fn Online::late(self : Online, ms : MatchState) -> Bool {
  self.debt > 0.0 && ms.point_state == Rally && ms.last_hit_by == Some(@rules.P)
}

///|
/// Does the ball move in this step?
fn Game::ball_due(self : Game, ms : MatchState, dt : Double) -> Bool {
  match self.online {
    Some(o) =>
      if o.late(ms) {
        o.debt = o.debt - dt * (1.0 - o.rate)
        o.share = o.share + o.rate
        if o.share < 1.0 {
          return false
        }
        o.share = o.share - 1.0
      }
    None => ()
  }
  true
}

// ---------------- hearing ----------------

///|
/// How many numbers a message has to bring; -1 = no such message.
fn message_size(kind : String) -> Int {
  match kind {
    "ready" => 2
    "place" => 5
    "toss" => 2
    "serve" => 12
    "shot" => 15
    "swing" => 2
    "dive" => 11
    "call" => 3
    "pause" | "go" | "again" => 0
    _ => -1
  }
}

///|
/// A message of the other computer.
pub fn online_message(kind : String, text : String, numbers : FixedArray[Double]) -> Unit {
  let self = g()
  let data = Array::from_fixed_array(numbers)
  let o = match self.online {
    Some(o) => o
    None => return
  }
  if data.length() != message_size(kind) {
    return
  }
  match kind {
    // these count while the match stands still, too
    "pause" => o.foe_paused = true
    "go" => o.foe_paused = false
    "again" => {
      o.foe_again = true
      self.online_rematch(o)
    }
    _ => {
      if self.state != Match || o.inbox.length() >= max_inbox {
        return
      }
      // of two places in a row only the later one counts
      if kind == "place" &&
        o.inbox.length() > 0 &&
        o.inbox[o.inbox.length() - 1].0 == "place" {
        o.inbox.pop() |> ignore
      }
      o.inbox.push((kind, text, data))
    }
  }
}

///|
fn Game::online_hear(self : Game, ms : MatchState, o : Online) -> Unit {
  let news = o.inbox.copy()
  o.inbox.clear()
  for one in news {
    let (kind, text, d) = one
    if d[0].to_int() != o.serve_no && kind != "ready" {
      continue // from before the last serve was due
    }
    match kind {
      "ready" => {
        o.foe_ready = d[0].to_int()
        o.foe_score = d[1]
      }
      "place" => {
        o.foe_x = -d[1]
        o.foe_z = -d[2]
        o.foe_vx = -d[3]
        o.foe_vz = -d[4]
        o.foe_age = 0.0
      }
      "toss" =>
        match serve_of(text) {
          Some(ty) => {
            ms.cpu.pos_x = -d[1]
            self.start_toss(ms, ty)
          }
          None => ()
        }
      "serve" => self.foe_serve(ms, o, text, d)
      "shot" => self.foe_shot(ms, o, text, d)
      "swing" => {
        let words = text.split(" ").map(fn(w) { w.to_string() }).collect()
        if words.length() == 2 {
          match str_to_shot(words[0]) {
            Some(ty) => {
              let fh = d[1] > 0.5
              ms.cpu.start_swing(ty, fh) |> ignore
              @ffi.host_start_swing(self.host, 1, words[0], fh, words[1])
            }
            None => ()
          }
        }
      }
      "dive" =>
        match str_to_shot(text) {
          Some(ty) => {
            ms.cpu.pos_x = -d[1]
            ms.cpu.pos_z = -d[2]
            let dive : @shots.Dive = {
              dx: -d[3],
              dz: -d[4],
              x: -d[5],
              y: d[6],
              z: -d[7],
              t: @vec.dmax(0.05, d[8]),
              len: d[9],
              q: d[10],
            }
            self.take_off(ms, @rules.C, dive, ty, 0.0)
          }
          None => ()
        }
      "call" =>
        if d[1].to_int() == o.shot_no && ms.last_hit_by == Some(@rules.P) &&
          ms.point_state == Rally {
          match call_of(d[2]) {
            Some(c) => {
              if c is Past || c is Out || c is Short {
                self.serve_was_in(ms)
              }
              self.decide(ms, c)
            }
            None => ()
          }
        }
      _ => ()
    }
  }
  // both sides count the points; they cannot differ unless something is broken
  if o.foe_ready == o.serve_no &&
    ms.point_state == PreServe &&
    o.foe_score != score_code(ms, @rules.C) {
    @ffi.host_online_broken(self.host)
  }
}

///|
/// Word about this player's serve came before its bounce was seen here: it was in.
fn Game::serve_was_in(self : Game, ms : MatchState) -> Unit {
  ignore(self)
  if ms.rally_phase == Serve {
    ms.rally_phase = Live
    ms.bounces = 1
    if ms.serve_number == 1 && server(ms) == @rules.P {
      ms.stats.p_first_in = ms.stats.p_first_in + 1
    }
  }
}

///|
/// Take over the ball of a message; false = it is not the shot that is due.
fn Game::foe_ball(self : Game, ms : MatchState, o : Online, d : Array[Double]) -> Bool {
  ignore(self)
  if d[1].to_int() != o.shot_no + 1 {
    return false
  }
  o.shot_no = o.shot_no + 1
  let b = ms.ball
  let (x, y, z) = (-d[2], d[3], -d[4])
  let jump = @vec.hypot3(b.px - x, b.py - y, b.pz - z)
  let near = b.active && jump < 5.0 // else it is simply put there
  o.off_x = if near { b.px - x } else { 0.0 }
  o.off_y = if near { b.py - y } else { 0.0 }
  o.off_z = if near { b.pz - z } else { 0.0 }
  b.active = true
  b.px = x
  b.py = y
  b.pz = z
  b.vx = -d[5]
  b.vy = d[6]
  b.vz = -d[7]
  b.sx = -d[8]
  b.sy = d[9]
  b.sz = -d[10]
  ms.was_active = false // no picture between the two places
  ms.last_hit_by = Some(@rules.C)
  ms.bounces = 0
  ms.serve_net_touched = false
  ms.ball_stamp = ms.ball_stamp + 1
  ms.was_there = false
  true
}

///|
fn Game::foe_serve(self : Game, ms : MatchState, o : Online, text : String, d : Array[Double]) -> Unit {
  if server(ms) != @rules.C || ms.point_state == PointOver || !self.foe_ball(ms, o, d) {
    return
  }
  ms.point_state = Rally
  ms.rally_phase = Serve
  ms.off_volley = false
  if ms.serve_number == 1 {
    ms.stats.c_first_serves = ms.stats.c_first_serves + 1
  }
  let speed = @vec.hypot3(ms.ball.vx, ms.ball.vy, ms.ball.vz)
  @ffi.host_serve_struck(self.host, 1, text)
  @ffi.host_sfx_hit(self.host, speed, "serve", ms.ball.px, ms.ball.pz, false, d[11])
  @ffi.host_serve_speed_toast(self.host, speed * 3.6)
  self.mark_landing(ms)
}

///|
fn Game::foe_shot(self : Game, ms : MatchState, o : Online, text : String, d : Array[Double]) -> Unit {
  if ms.point_state != Rally || ms.last_hit_by != Some(@rules.P) {
    return
  }
  self.serve_was_in(ms)
  if !self.foe_ball(ms, o, d) {
    return
  }
  let volley = d[11] > 0.5
  ms.off_volley = volley
  ms.stats.rally_shots = ms.stats.rally_shots + 1
  if volley {
    ms.stats.c_came_net = true
  }
  @ffi.host_sfx_hit(
    self.host, @vec.hypot3(ms.ball.vx, ms.ball.vy, ms.ball.vz), text, ms.ball.px, ms.ball.pz,
    d[12] > 0.5, d[14],
  )
  if d[13] > 0.5 {
    @ffi.host_crowd_gasp(self.host)
  }
  self.mark_landing(ms)
}

///|
/// One step of the other player: on from the last known place, the way they ran.
fn Game::foe_step(self : Game, ms : MatchState, o : Online, dt : Double) -> Unit {
  ignore(self)
  let p = ms.cpu
  p.update(dt, 0.0, 0.0) // the swing, or a dive
  if p.diving() {
    return
  }
  o.foe_age = o.foe_age + dt
  let ran = @vec.dmin(o.foe_age, foe_guess)
  let runs = o.foe_age < foe_guess
  p.vel_x = if runs { o.foe_vx } else { 0.0 }
  p.vel_z = if runs { o.foe_vz } else { 0.0 }
  let x = p.pos_x + p.vel_x * dt
  let z = p.pos_z + p.vel_z * dt
  let k = dt / foe_catch_up
  p.pos_x = @vec.clampd(
    x + (o.foe_x + o.foe_vx * ran - x) * k, @physics.player_x_min, @physics.player_x_max,
  )
  p.pos_z = @vec.clampd(
    z + (o.foe_z + o.foe_vz * ran - z) * k, -@physics.player_z_max, -0.5,
  )
}

// ---------------- beginning and end ----------------

///|
/// The two computers have found each other; `first` = this side serves first.
pub fn online_start(first : Bool, games : Int, foe_left : Bool) -> Unit {
  let self = g()
  if self.state != Lobby || !games_options.contains(games) {
    return
  }
  self.online = Some(new_online(first, games, foe_left))
  self.start_match()
}

///|
/// Back from the screen where codes are made and entered.
pub fn online_cancel() -> Unit {
  let self = g()
  if self.state == Lobby {
    self.back_to_home()
  }
}

///|
/// The line is down (true) or up again (false): the match stands still meanwhile.
pub fn online_hold(down : Bool) -> Unit {
  match g().online {
    Some(o) => o.held = down
    None => ()
  }
}

///|
/// The other side is gone for good. A match that has a winner goes on to its statistics,
/// without a rematch; any other ends here.
pub fn online_over() -> Unit {
  let self = g()
  if self.online is None {
    return
  }
  self.online = None
  self.paused = false
  @ffi.host_online_note(self.host, "")
  if self.state == Match {
    @ffi.host_hide_pause(self.host)
    if !online_was_played() {
      self.teardown_match()
      self.state = Lobby // the host says why
    }
  }
}

///|
/// The match was played to its end; its statistics are on the screen, or about to be.
pub fn online_was_played() -> Bool {
  let self = g()
  self.state == Results || (self.ms is Some(ms) && !(ms.m.winner is None))
}

///|
/// This side goes.
fn Game::leave_online(self : Game) -> Unit {
  if self.online is Some(_) {
    self.online = None
    @ffi.host_online_note(self.host, "")
    @ffi.host_online_leave(self.host)
  }
}

///|
fn Game::want_rematch(self : Game) -> Unit {
  match self.online {
    Some(o) =>
      if !o.again {
        o.again = true
        self.tell("again", "", [])
        self.online_rematch(o)
      }
    None => self.back_to_home() // the other side has left
  }
}

///|
fn Game::online_rematch(self : Game, o : Online) -> Unit {
  if o.again && o.foe_again && self.state == Results {
    @ffi.host_online_note(self.host, "")
    let next = new_online(!o.first, o.games, o.foe_left)
    next.held = o.held
    self.online = Some(next)
    self.start_match()
  }
}

///|
/// What the player should know about the other side.
fn Game::online_news(self : Game) -> Unit {
  match self.online {
    Some(o) => {
      let note = if o.held {
        "Connection lost. Trying again..."
      } else if self.state == Results {
        if o.again {
          "Waiting for your opponent..."
        } else if o.foe_again {
          "Your opponent wants a rematch"
        } else {
          ""
        }
      } else if o.foe_paused {
        "Your opponent has paused the match"
      } else {
        match self.ms {
          Some(ms) =>
            if ms.point_state == PreServe &&
              server(ms) == @rules.P &&
              ms.state_timer > 0.5 &&
              !self.may_toss() {
              "Waiting for your opponent..."
            } else {
              ""
            }
          None => ""
        }
      }
      if note != o.note {
        o.note = note
        @ffi.host_online_note(self.host, note)
      }
    }
    None => ()
  }
}
