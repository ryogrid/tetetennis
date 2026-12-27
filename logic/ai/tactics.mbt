// How the CPU thinks about a point: what kind of ball it is facing, what it is
// trying to build, what it has noticed about its opponent and how it feels
// about the score. ai.mbt turns the result into movement and swings.
//
// Everything is in the CPU's own view (it plays the -z half, its opponent the
// +z half). Its opponent is right-handed and faces -z, so a ball to the
// opponent's right (larger x) meets the forehand of a right-hander, and the
// backhand of a left-hander (Ai::foe_hand).

///|
// What separates the levels as players, beyond feet and reactions.
pub(all) struct Skill {
  plan : Double // how often it plays a combination instead of shot by shot
  sense : Double // how often it reads a situation for what it is
  adapt : Double // how much it plays on what it has learned about the opponent
  heat : Double // charge it puts behind an attacking ball, 0..1
  anticipate : Double // shades towards the opponent's favourite reply
  recover : Double // how well it gets back into position after its shot
  net_play : Double // how readily it follows a good ball to the net
  nerves : Double // how much a big point tightens it
}

///|
pub fn skill_by_id(id : String) -> Skill {
  match id {
    // keeps the ball going down the middle, picks odd shots, tightens up
    "easy" =>
      {
        plan: 0.10, sense: 0.55, adapt: 0.0, heat: 0.0, anticipate: 0.0,
        recover: 0.45, net_play: 0.15, nerves: 1.0,
      }
    // sees what every serious player sees and is sharp enough to use it
    "hard" =>
      {
        plan: 0.75, sense: 1.0, adapt: 1.0, heat: 0.35, anticipate: 0.6,
        recover: 1.0, net_play: 0.9, nerves: 0.1,
      }
    _ =>
      {
        plan: 0.40, sense: 0.85, adapt: 0.5, heat: 0.22, anticipate: 0.3,
        recover: 0.8, net_play: 0.5, nerves: 0.5,
      }
  }
}

///|
/// The kind of match the CPU wants to play. It decides when it comes to the net
/// and how it starts its service points; strokes, feet and errors are the same.
pub(all) enum Play {
  Baseliner // trades strokes from the baseline and goes back there after a short ball
  AllRounder // comes in when the rally offers a chance, now and then behind a serve
  ServeVolleyer // flat first serve and straight to the net
} derive(Eq)

///|
/// In the order of the setup screen.
pub let plays : Array[Play] = [Baseliner, AllRounder, ServeVolleyer]

///|
// How often the serve-and-volleyer also comes in behind its second serve.
let second_serve_rush : Double = 0.5

///|
// How deep an attacking ball (metres from the net) the serve-and-volleyer comes in on.
let approach_depth_sv : Double = 11.0

///|
// Once on its way in, only a ball deeper than this turns the serve-and-volleyer back.
let turn_back_depth : Double = 9.0

///|
// Where a planned ball goes, relative to the rally.
enum Way {
  Cross // the long diagonal: safe, and it opens the court
  Line // down the line
  Again // the corner it went to last
  Switch // the other corner
  Weak // the wing that has been breaking down
}

///|
struct Step {
  types : Array[@shots.ShotType] // any of these fits
  way : Way
  deep : Bool
  follow : Bool // go to the net behind it
}

// The combinations. Each is a sentence a coach would say; a ball that puts the
// CPU on the run ends the plan.
///|
let patterns : Array[Array[Step]] = [
  // pull them wide crosscourt until the line is open
  [
    { types: [Topspin], way: Cross, deep: true, follow: false },
    { types: [Topspin, Slice], way: Cross, deep: true, follow: false },
    { types: [Flat], way: Line, deep: true, follow: false },
  ],
  // float a slice at the weak wing, then speed up into the space
  [
    { types: [Slice], way: Weak, deep: true, follow: false },
    { types: [Flat, Topspin], way: Switch, deep: true, follow: false },
  ],
  // lean on one corner, then go behind them as they run to cover the other
  [
    { types: [Topspin], way: Weak, deep: true, follow: false },
    { types: [Topspin], way: Switch, deep: true, follow: false },
    { types: [Flat, Topspin], way: Again, deep: true, follow: false },
  ],
  // push them back with height, bring them in, make them run back
  [
    { types: [Topspin], way: Cross, deep: true, follow: false },
    { types: [Drop], way: Line, deep: false, follow: false },
    { types: [Lob, Topspin], way: Switch, deep: true, follow: false },
  ],
  // approach the weak wing and finish at the net (last: the baseliner leaves it out)
  [
    { types: [Topspin, Slice], way: Weak, deep: true, follow: false },
    { types: [Slice, Flat], way: Weak, deep: true, follow: true },
  ],
]

///|
// What the CPU carries from ball to ball and point to point.
pub(all) struct Mind {
  mut awake : Bool // the day's form has been drawn
  // today's taste, so that two matches do not feel alike
  mut like_flat : Double
  mut like_topspin : Double
  mut like_slice : Double
  mut like_touch : Double
  mut bold : Double
  // notes on the opponent; old news fades
  mut fh_faced : Double
  mut fh_failed : Double
  mut bh_faced : Double
  mut bh_failed : Double
  mut went_cross : Double
  mut went_line : Double
  // the point being played
  mut tension : Double // 0..1
  mut lead : Int // own points minus theirs in this game
  mut pattern : Int // index into patterns, -1 = none
  mut step : Int
  mut struck : Int // own strokes so far
  mut noted : Int // stamp of the opponent's last ball already in the notes
  mut last_type : @shots.ShotType
  mut type_run : Int // how many times in a row
  mut last_x : Double // where the last ball went
  mut way_run : Int
  mut to_forehand : Bool // the wing the last ball asked a question of
  mut left_x : Double // where it stood when it hit
  mut back_foot : Bool // the last ball was a scramble
  // serving
  mut pause : Double // seconds of ritual before the toss
  mut last_spot : Int // 0 none, 1 wide, 2 body, 3 T
  mut spot_run : Int
}

///|
fn new_mind() -> Mind {
  {
    awake: false,
    like_flat: 0.0,
    like_topspin: 0.0,
    like_slice: 0.0,
    like_touch: 0.0,
    bold: 0.0,
    fh_faced: 0.0,
    fh_failed: 0.0,
    bh_faced: 0.0,
    bh_failed: 0.0,
    went_cross: 0.0,
    went_line: 0.0,
    tension: 0.2,
    lead: 0,
    pattern: -1,
    step: 0,
    struck: 0,
    noted: -1,
    last_type: Lob,
    type_run: 0,
    last_x: 0.0,
    way_run: 0,
    to_forehand: true,
    left_x: 0.0,
    back_foot: false,
    pause: 1.0,
    last_spot: 0,
    spot_run: 0,
  }
}

// ------------------------------------------------------------------- memory

///|
let fade : Double = 0.93 // weight an observation keeps when the next one comes

// How much more often the backhand fails than the forehand, about -1..1. A
// backhand is presumed a little weaker until this opponent shows otherwise.
///|
fn backhand_weakness(m : Mind) -> Double {
  let bh = (m.bh_failed + 0.9) / (m.bh_faced + 2.5)
  let fh = (m.fh_failed + 0.6) / (m.fh_faced + 2.5)
  @vec.clampd((bh - fh) * 1.6, -1.0, 1.0)
}

///|
// Records how the opponent coped with the CPU's last ball.
fn note_answer(m : Mind, failed : Bool) -> Unit {
  if m.struck == 0 {
    return
  }
  let f = if failed { 1.0 } else { 0.0 }
  if m.to_forehand {
    m.fh_faced = m.fh_faced * fade + 1.0
    m.fh_failed = m.fh_failed * fade + f
  } else {
    m.bh_faced = m.bh_faced * fade + 1.0
    m.bh_failed = m.bh_failed * fade + f
  }
}

///|
// Records whether the opponent went crosscourt or down the line.
fn note_direction(m : Mind, from_x : Double, to_x : Double) -> Unit {
  if @vec.dabs(to_x) < 1.2 {
    return // down the middle says nothing
  }
  let cross = from_x * to_x < 0.0
  m.went_cross = m.went_cross * fade + (if cross { 1.0 } else { 0.0 })
  m.went_line = m.went_line * fade + (if cross { 0.0 } else { 1.0 })
}

///|
// The favourite reply, -1 (always the line) .. 1 (always crosscourt).
fn cross_habit(m : Mind) -> Double {
  (m.went_cross - m.went_line) / (m.went_cross + m.went_line + 3.0)
}

///|
/// The point is over: `won` by this CPU.
pub fn end_point(ai : Ai, won : Bool) -> Unit {
  if won {
    note_answer(ai.mind, true)
  }
  ai.mind.struck = 0
}

///|
/// A point (or a second serve) is about to start. `tension` 0..1 is how much
/// hangs on it, `lead` the CPU's points minus its opponent's in this game.
pub fn begin_point(ai : Ai, tension : Double, lead : Int, rng : @rng.Gauss) -> Unit {
  let m = ai.mind
  if !m.awake {
    m.awake = true
    m.like_flat = rng.draw() * 0.09
    m.like_topspin = rng.draw() * 0.09
    m.like_slice = rng.draw() * 0.09
    m.like_touch = rng.draw() * 0.09
    m.bold = rng.draw() * 0.12
  }
  m.tension = tension
  m.lead = lead
  m.pattern = -1
  m.step = 0
  m.struck = 0
  m.type_run = 0
  m.way_run = 0
  m.back_foot = false
  ai.at_net = false
  // nobody serves to a metronome, and big points take longer
  m.pause = 0.85 + 0.65 * rng.uniform() + 0.5 * tension * ai.skill.nerves
}

///|
/// Seconds the CPU takes before it tosses the ball.
pub fn serve_pause(ai : Ai) -> Double {
  ai.mind.pause
}

///|
/// How much further back than usual the CPU waits for a serve (m).
pub fn return_setback(ai : Ai, second_serve : Bool) -> Double {
  match ai.diff.id {
    "hard" => if second_serve { -0.8 } else { 0.2 } // steps in on a second serve
    "easy" => 0.4
    _ => if second_serve { -0.3 } else { 0.1 }
  }
}

///|
/// Extra looseness of the swing on a big point (1 = none).
fn tightness(ai : Ai) -> Double {
  1.0 + ai.skill.nerves * @vec.dmax(0.0, ai.mind.tension - 0.2) * 0.6
}

// ---------------------------------------------------------------- situation

///|
enum Phase {
  Defend // on the run or pushed back: stay in the point
  Rushed // the ball is here before it is ready, but within a step or two
  Build // time, but no opening yet
  Attack // short ball or open court
  AtNet // taking it out of the air
} derive(Eq)

///|
struct Look {
  x : Double // strike point
  y : Double
  z : Double
  spare : Double // seconds left once it gets there
  run : Double // metres to get there
  pace : Double // of the incoming ball
  air : Bool // before the bounce
}

///|
fn read_phase(look : Look, human_x : Double) -> Phase {
  let depth = @vec.dabs(look.z)
  if look.air {
    AtNet
  } else if look.run > 4.0 || look.spare < -0.45 || (depth > 14.2 && look.run > 2.0) {
    Defend
  } else if look.spare < 0.05 {
    Rushed
  } else if depth < 10.4 ||
    (@vec.dabs(human_x) > 2.4 && look.run < 2.8) ||
    // time to set the feet and a ball that sits up
    (depth < 12.4 && look.run < 1.8 && look.spare > 0.25 && look.y > 0.6) {
    Attack
  } else {
    Build
  }
}

///|
// How natural a shot type is in a phase, before anything else is considered.
fn type_taste(
  phase : Phase,
  ty : @shots.ShotType,
  look : Look,
  human_z : Double,
) -> Double {
  let base = match (phase, ty) {
    (Defend, Slice) => 0.28
    (Defend, Topspin) => 0.30
    (Defend, Lob) => 0.22
    (Defend, Flat) => 0.0
    (Defend, Drop) => -0.6
    (Rushed, Flat) => 0.48 // block it back with its own pace
    (Rushed, Topspin) => 0.36
    (Rushed, Slice) => 0.20
    (Rushed, Lob) => -0.1
    (Rushed, Drop) => -0.4
    (Build, Topspin) => 0.42
    (Build, Slice) => 0.18
    (Build, Flat) => 0.46
    (Build, Lob) => -0.25
    (Build, Drop) => -0.15
    (Attack, Flat) => 0.68
    (Attack, Topspin) => 0.36
    (Attack, Slice) => 0.14
    (Attack, Drop) => 0.22
    (Attack, Lob) => -0.4
    (AtNet, Flat) => 0.5
    (AtNet, Slice) => 0.15
    (AtNet, Drop) => 0.1
    (AtNet, Topspin) => -0.5
    (AtNet, Lob) => -0.6
  }
  let feel = match ty {
    // a low ball has to be lifted or carved, a high one can be hit through
    Flat => if look.y < 0.5 { -0.22 } else if look.y > 1.25 { 0.10 } else { 0.0 }
    Slice => if look.y < 0.5 { 0.10 } else if look.pace > 24.0 { 0.12 } else { 0.0 }
    // the opponent's depth decides whether touch makes sense at all
    Drop => if human_z > 13.6 { 0.45 } else if human_z > 12.8 { 0.22 } else if human_z < 9.5 { -0.6 } else { 0.0 }
    Lob => if human_z < net_play_z + 1.0 { 0.35 } else { 0.0 }
    Topspin => 0.0
  }
  base + feel
}

///|
// Has the opponent moved so much since the plan was made that it is worth
// another look? Coming to the net always is.
fn plan_outdated(ai : Ai, human_x : Double, human_z : Double) -> Bool {
  (human_z < net_play_z) != (ai.planned_human_z < net_play_z) ||
  @vec.dabs(human_x - ai.planned_human_x) > 2.4
}

///|
fn sign_of(x : Double) -> Double {
  if x < 0.0 {
    -1.0
  } else {
    1.0
  }
}

///|
// Any combination may come up, but one that works on a wing is likelier the
// surer the CPU is that a wing is weak.
fn pick_pattern(weak : Double, play : Play, rng : @rng.Gauss) -> Int {
  let n = if play == Baseliner { patterns.length() - 1 } else { patterns.length() }
  let any = fn() { (rng.uniform() * n.to_double()).to_int() }
  let first = any()
  let on_wing = patterns[first].iter().any(fn(s) { s.way is Weak })
  if on_wing || rng.uniform() > @vec.dabs(weak) * 1.5 {
    first
  } else {
    any()
  }
}

///|
// Which way (sign of the target's x) a planned step points.
// `weak` > 0: it believes the wing on the opponent's left is the weaker one.
fn way_sign(way : Way, m : Mind, look : Look, weak : Double) -> Double {
  match way {
    Cross => -sign_of(look.x)
    Line => sign_of(look.x)
    Again => sign_of(m.last_x)
    Switch => -sign_of(m.last_x)
    Weak => if weak >= 0.0 { -1.0 } else { 1.0 }
  }
}

// The nine targets a player aims at, in the hitter's frame (see
// design_docs/ball-control-and-aiming.md).
///|
let cells : Array[(Double, Double)] = [
  (-1.0, 1.0),
  (0.0, 1.0),
  (1.0, 1.0),
  (-1.0, 0.0),
  (0.0, 0.0),
  (1.0, 0.0),
  (-1.0, -1.0),
  (0.0, -1.0),
  (1.0, -1.0),
]

///|
fn type_liking(ai : Ai, ty : @shots.ShotType) -> Double {
  let m = ai.mind
  let bias = style_bias(ai.style)
  match ty {
    Flat => m.like_flat + bias.flat * 0.6
    Topspin => m.like_topspin + bias.topspin * 0.6
    Slice => m.like_slice + bias.slice * 0.6
    Lob => m.like_touch * 0.5
    Drop => m.like_touch
  }
}

///|
// Chooses the ball to hit: every type and target gets a score for how much
// sense it makes, and the choice is drawn from those scores, the sharper the
// better the player.
fn choose_stroke(ai : Ai, ctx : AiCtx, look : Look, rng : @rng.Gauss) -> StrokePlan {
  let m = ai.mind
  let sk = ai.skill
  // balance studies force a shot type; then only the target is chosen
  let forced : @shots.ShotType? = if ctx.is_return && ai.return_slice {
    Some(Slice)
  } else {
    ai.forced_type
  }
  let mut phase = read_phase(look, ctx.human_x)
  if phase != AtNet && rng.uniform() > sk.sense {
    // misjudged: plays the ball it wishes it had
    phase = if rng.uniform() < 0.35 { Attack } else { Build }
  }
  let human_in = ctx.human_z < net_play_z
  let weak = backhand_weakness(m) * sk.adapt
  // the same by side of the court: > 0 when it is the opponent's left
  let weak_left = weak * ai.foe_hand
  // carry on with the plan, or start one when there is time to
  if phase == Defend || phase == AtNet || human_in {
    m.pattern = -1
  } else if m.pattern >= 0 && m.step >= patterns[m.pattern].length() {
    m.pattern = -1
  }
  if m.pattern < 0 && phase != Defend && phase != AtNet && !human_in &&
    rng.uniform() < sk.plan {
    m.pattern = pick_pattern(weak, ai.play, rng)
    m.step = 0
  }
  let step : Step? = if m.pattern >= 0 { Some(patterns[m.pattern][m.step]) } else { None }
  // how carefully it aims: nerves and a deficit make for safer targets
  let care = @vec.clampd(
    1.0 + sk.nerves * (m.tension - 0.2) * 0.8 - m.bold -
    0.07 * sk.sense * @vec.clampd(m.lead.to_double(), -2.0, 3.0),
    0.5, 1.8,
  )
  let stretch = @vec.dmin(look.run / 6.0, 1.0)
  let bias = style_bias(ai.style)
  let trigger = rng.uniform()
  let touch = tactical_shot_type(ctx.human_z, trigger, ai.diff.id)
  let kinds : Array[@shots.ShotType] = match forced {
    Some(ty) => [ty]
    None => [Flat, Topspin, Slice, Lob, Drop]
  }
  let mut best = -1.0e18
  let mut pick : StrokePlan = {
    type_: match forced { Some(ty) => ty; None => Topspin },
    aim_x: 0.0,
    aim_depth: 0.0,
    charge: 0.0,
    follow: false,
    tx: 0.0,
    scramble: false,
  }
  let mut pick_x = 0.0
  for ty in kinds {
    let taste = type_taste(phase, ty, look, ctx.human_z) +
      type_liking(ai, ty) -
      // variety: the same spin three times running is what a machine does
      (if ty == m.last_type { 0.07 * @vec.dmin(m.type_run.to_double(), 4.0) } else { 0.0 }) +
      (match touch {
        Some(t) => if t == ty { 0.7 } else { 0.0 }
        None => 0.0
      })
    for cell in cells {
      let (cx, cz) = cell
      let touch_shot = ty == Drop || ty == Lob
      if ty == Drop && cz >= 0.0 {
        continue // a drop is meant to be short
      }
      if ty == Lob && cz < 0.0 {
        continue
      }
      let (x_right, _) = @shots.rally_cell_target(cx, cz, ty)
      let tx = -x_right // the hitter's right is -x for the player at -z
      let mut u = taste
      // away from the opponent, and further the more the ball invites it
      let gap = @vec.dabs(tx - ctx.human_x) / 8.0
      u = u +
        gap *
        (match phase {
          Attack => 0.95
          AtNet => 1.1
          Build => 0.45
          Rushed => 0.35
          Defend => 0.15
        }) *
        (0.35 + 0.65 * sk.sense)
      // behind an opponent who is already running for the open court
      if @vec.dabs(ctx.human_vx) > 2.5 && ctx.human_vx * (tx - ctx.human_x) < 0.0 && cx != 0.0 {
        u = u + 0.32 * sk.adapt
      }
      // the wing that has been failing
      if cx != 0.0 {
        u = u + (if tx < ctx.human_x { 0.40 } else { -0.40 }) * weak_left
      }
      // length is a virtue, a short ball an invitation unless it is an angle
      if cz > 0.0 {
        u = u + (if phase == Defend { 0.02 } else { 0.12 })
      } else if cz < 0.0 && !touch_shot {
        u = u -
          (if human_in {
            -0.15 // dip it at the feet of someone at the net
          } else if phase == AtNet {
            0.05
          } else if phase == Attack && cx != 0.0 {
            0.25
          } else {
            0.60
          })
      }
      // corners cost safety
      if cx != 0.0 && cz != 0.0 {
        u = u -
          care *
          (match phase {
            Defend => 0.30
            Rushed => 0.18
            Build => 0.10
            Attack => 0.04
            AtNet => 0.0
          })
      }
      if cx == 0.0 {
        // the middle: safe in trouble, and where a weaker player's ball ends up
        u = u + (if phase == Defend { 0.18 * care } else { 0.0 }) + 0.45 * (1.0 - sk.sense)
      } else if tx * m.last_x > 0.0 {
        u = u - 0.05 * @vec.dmin(m.way_run.to_double(), 4.0)
      }
      if ty == Flat {
        u = u - 0.45 * stretch
      }
      u = u +
        (if cx != 0.0 && cz != 0.0 { bias.corner * 0.5 } else { 0.0 }) +
        (if cz < 0.0 { bias.short_ * 0.5 } else { 0.0 })
      match step {
        Some(s) => {
          let mut fits = false
          for t in s.types {
            if t == ty {
              fits = true
            }
          }
          if fits &&
            cx != 0.0 &&
            tx * way_sign(s.way, m, look, weak_left) > 0.0 &&
            (cz >= 0.0) == s.deep {
            u = u + 0.75
          }
        }
        None => ()
      }
      // a draw proportional to exp(score / choice_noise)
      let r = @vec.dmax(1.0e-9, rng.uniform())
      u = u - ai.diff.choice_noise * @math.ln(-@math.ln(r) + 1.0e-12)
      if u > best {
        best = u
        pick_x = tx
        pick = { ..pick, type_: ty, aim_x: cx, aim_depth: cz }
      }
    }
  }
  // how hard: flat out on an opening, held back when building, sometimes a
  // deliberate change of pace
  let spirit = rng.uniform()
  let charge = match phase {
    Attack => sk.heat * (0.6 + 0.4 * spirit)
    Build => if spirit < 0.25 { 0.0 } else { sk.heat * 0.5 * spirit }
    _ => 0.0
  }
  // follow a good approach in
  let from = if ai.play == ServeVolleyer { approach_depth_sv } else { 9.5 }
  let approach = phase == Attack &&
    @vec.dabs(look.z) < from &&
    pick.aim_depth >= 0.0 &&
    pick.type_ != Drop &&
    pick.type_ != Lob
  let planned = match step {
    Some(s) => s.follow
    None => false
  }
  let follow = match ai.play {
    Baseliner => false
    AllRounder =>
      phase == AtNet ||
      planned ||
      (approach && rng.uniform() < sk.net_play * (0.4 + ai.stats.net / 100.0))
    ServeVolleyer => phase == AtNet || ai.at_net || planned || approach
  }
  { ..pick, charge, follow, tx: pick_x, scramble: phase == Defend }
}

///|
// Takes note of the ball it is hitting now.
fn remember(ai : Ai, human_x : Double, cpu_x : Double) -> Unit {
  let m = ai.mind
  let x = ai.plan_x
  m.step = m.step + 1
  m.struck = m.struck + 1
  if ai.plan_type == m.last_type {
    m.type_run = m.type_run + 1
  } else {
    m.type_run = 1
  }
  if x * m.last_x > 0.0 {
    m.way_run = m.way_run + 1
  } else {
    m.way_run = 1
  }
  m.last_type = ai.plan_type
  m.last_x = x
  m.to_forehand = (x - human_x) * ai.foe_hand >= 0.0
  m.back_foot = ai.plan_scramble
  m.left_x = cpu_x
}

///|
// Where to wait for the reply: cover the angles, lean towards the reply this
// opponent likes, and (weaker players) stay near where the ball was hit.
fn waiting_spot(ai : Ai, human_x : Double) -> (Double, Double) {
  let m = ai.mind
  let sk = ai.skill
  let mut x = human_x * -0.2
  // their crosscourt reply from human_x lands on the opposite side of the court
  if @vec.dabs(human_x) > 0.8 {
    x = x - sign_of(human_x) * cross_habit(m) * sk.anticipate * 1.4
  }
  x = @vec.clampd(x, -2.0, 2.0)
  x = x * sk.recover + @vec.clampd(m.left_x, -3.2, 3.2) * (1.0 - sk.recover)
  let z = if ai.at_net {
    -4.6
  } else if m.back_foot {
    -13.0
  } else {
    -12.3
  }
  (x, z)
}

// ------------------------------------------------------------------- serving

///|
pub(all) struct ServePlan {
  type_ : @shots.ServeType
  preset : @shots.Preset // lateral tactic (box frame); converted via preset_aim_x
  row : Double // depth row cell: 1 deep / 0 safe / -1 short
  power : Double // serve power-meter value [0,1]
}

///|
/// `deuce` = serving from the right-hand (deuce) side.
pub fn choose_serve(ai : Ai, is_second : Bool, deuce : Bool, rng : @rng.Gauss) -> ServePlan {
  let m = ai.mind
  let sk = ai.skill
  let diff = ai.diff
  // --- spin
  let r = rng.uniform()
  let slice_p = (if ai.style == "slicer" { 0.38 } else if ai.style == "server" { 0.24 } else { 0.22 }) +
    m.like_slice
  let type_ : @shots.ServeType = if ai.play == ServeVolleyer && !is_second {
    ServeFlat
  } else if is_second {
    // a second serve has to go in; good players still change its shape
    if r < 0.32 * sk.sense {
      ServeSlice
    } else if m.lead >= 2 && r > 1.0 - 0.18 * sk.adapt {
      ServeFlat
    } else {
      ServeKick
    }
  } else if r < slice_p {
    ServeSlice
  } else if r > 1.0 - 0.14 * sk.sense {
    ServeKick // the odd kicker keeps a returner honest
  } else {
    ServeFlat
  }
  // --- spot: 1 wide, 2 body, 3 T
  let mut wide = if is_second { 0.7 } else { 1.0 }
  let mut body = (if is_second { 1.3 } else { 0.55 }) + 0.9 * (1.0 - sk.sense)
  let mut tee = if is_second { 0.7 } else { 0.95 }
  // wide is a right-hander's forehand from the deuce side and the backhand from
  // the ad side; a left-hander has it the other way round
  let weak = backhand_weakness(m) * sk.adapt
  let wide_is_forehand = deuce == (ai.foe_hand > 0.0)
  let wide_is_backhand = if wide_is_forehand { -1.0 } else { 1.0 }
  wide = wide * (1.0 + 0.7 * weak * wide_is_backhand)
  tee = tee * (1.0 - 0.7 * weak * wide_is_backhand)
  // not the same spot all day
  let tired = 1.0 / (1.0 + 0.5 * sk.sense * m.spot_run.to_double())
  match m.last_spot {
    1 => wide = wide * tired
    2 => body = body * tired
    3 => tee = tee * tired
    _ => ()
  }
  // a big point narrows the ambition of a nervous server
  body = body + sk.nerves * @vec.dmax(0.0, m.tension - 0.2) * 0.6
  let pick = rng.uniform() * (wide + body + tee)
  let (preset, spot) : (@shots.Preset, Int) = if pick < wide {
    (Wide, 1)
  } else if pick < wide + body {
    (Body, 2)
  } else {
    (T, 3)
  }
  m.spot_run = if spot == m.last_spot { m.spot_run + 1 } else { 1 }
  m.last_spot = spot
  // --- depth: near the line on a first serve, more often the better the server
  let deep_p = if is_second {
    0.0
  } else if diff.id == "hard" {
    0.5
  } else if diff.id == "easy" {
    0.1
  } else {
    0.3
  }
  let row = if rng.uniform() < deep_p { 1.0 } else { 0.0 }
  // --- pace: big first, safer second, now and then something off
  let base = (if is_second { 0.58 } else { 0.74 }) + diff.serve_q
  let off = if !is_second && rng.uniform() < 0.15 { 0.16 } else { 0.0 }
  let power = @vec.clampd(
    base - off + 0.18 * rng.uniform() * (0.5 + ai.stats.ctl / 200.0),
    0.4, 0.98,
  )
  let rush = match ai.play {
    Baseliner => false
    // serve and volley, as a surprise
    AllRounder =>
      !is_second &&
      preset != Body &&
      rng.uniform() < 0.30 * sk.net_play * ai.stats.net / 100.0
    ServeVolleyer => !is_second || rng.uniform() < second_serve_rush
  }
  ai.at_net = rush
  m.left_x = 0.0
  m.back_foot = false
  m.to_forehand = match preset {
    Wide => wide_is_forehand
    T => !wide_is_forehand
    Body => true
  }
  m.struck = 1
  { type_, preset, row, power }
}
