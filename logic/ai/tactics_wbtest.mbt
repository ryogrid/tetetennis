// Whitebox tests for how the CPU thinks (tactics.mbt).

///|
fn ctx_for(human_x : Double, human_z : Double, cpu_x : Double) -> AiCtx {
  {
    ball: @physics.make_ball(),
    ball_stamp: 1,
    surface: @physics.surface_hard,
    cpu_x,
    cpu_z: -12.3,
    cpu_swinging: false,
    human_x,
    human_z,
    human_vx: 0.0,
    game_time: 0.0,
    can_hit: true,
    bounced: true,
    busy: 0.0,
    is_return: false,
  }
}

///|
// A rally ball at waist height with time to play it.
fn easy_look(x : Double) -> Look {
  { x, y: 0.9, z: -12.8, spare: 0.4, run: 1.0, pace: 18.0, air: false }
}

///|
struct Tally {
  mut n : Int
  mut middle : Int
  mut to_backhand : Int
  mut to_forehand : Int
  types : Array[Int] // flat, topspin, slice, lob, drop
  mut longest_run : Int
}

///|
fn type_index(t : @shots.ShotType) -> Int {
  match t {
    Flat => 0
    Topspin => 1
    Slice => 2
    Lob => 3
    Drop => 4
  }
}

///|
fn play(ai : Ai, ctx : AiCtx, n : Int, seed : Int) -> Tally {
  let rng = @rng.Gauss::new(seed)
  let out : Tally = {
    n, middle: 0, to_backhand: 0, to_forehand: 0, types: [0, 0, 0, 0, 0], longest_run: 0,
  }
  for i = 0; i < n; i = i + 1 {
    if i % 6 == 0 {
      begin_point(ai, 0.2, 0, rng)
    }
    let plan = choose_stroke(ai, ctx, easy_look(if i % 2 == 0 { 2.0 } else { -2.0 }), rng)
    ai.plan_type = plan.type_
    ai.plan_x = plan.tx
    ai.plan_scramble = plan.scramble
    remember(ai, ctx.human_x, ctx.cpu_x)
    let k = type_index(plan.type_)
    out.types[k] = out.types[k] + 1
    if plan.aim_x == 0.0 {
      out.middle = out.middle + 1
    } else if plan.tx < ctx.human_x {
      out.to_backhand = out.to_backhand + 1
    } else {
      out.to_forehand = out.to_forehand + 1
    }
    if ai.mind.type_run > out.longest_run {
      out.longest_run = ai.mind.type_run
    }
  }
  out
}

///|
fn ace(level : String) -> Ai {
  create_ai(@shots.characters[4], level)
}

///|
test "every level mixes its spins and never falls into one shot" {
  for level in ["easy", "normal", "hard"] {
    let t = play(ace(level), ctx_for(0.0, 12.5, 0.0), 600, 11)
    for k in [0, 1, 2] {
      assert_true(t.types[k] > 60) // flat, topspin and slice: over 10 % each
      assert_true(t.types[k] < 420) // and none over 70 %
    }
    assert_true(t.types[4] > 0) // and a drop now and then
  }
}

///|
test "a weaker player plays down the middle, a better one makes you run" {
  let ctx = ctx_for(0.0, 12.5, 0.0)
  let easy = play(ace("easy"), ctx, 600, 5)
  let normal = play(ace("normal"), ctx, 600, 5)
  let hard = play(ace("hard"), ctx, 600, 5)
  assert_true(easy.middle > normal.middle)
  assert_true(normal.middle > hard.middle)
}

///|
test "a wing that keeps failing gets more balls, the more so the better the player" {
  let share = fn(level : String, backhand_fails : Bool) {
    let ai = ace(level)
    // twenty answers from each wing, one of them breaking down
    for i = 0; i < 40; i = i + 1 {
      ai.mind.struck = 1
      ai.mind.to_forehand = i % 2 == 0
      note_answer(ai.mind, ai.mind.to_forehand != backhand_fails && i % 6 < 4)
    }
    let t = play(ai, ctx_for(0.0, 12.5, 0.0), 600, 21)
    t.to_backhand.to_double() / (t.to_backhand + t.to_forehand).to_double()
  }
  let hard_gap = share("hard", true) - share("hard", false)
  let normal_gap = share("normal", true) - share("normal", false)
  let easy_gap = share("easy", true) - share("easy", false)
  assert_true(hard_gap > 0.25)
  assert_true(hard_gap > normal_gap)
  assert_true(normal_gap > easy_gap)
  assert_true(@vec.dabs(easy_gap) < 0.001) // the easy player does not notice
}

///|
test "someone at the net is lobbed or passed, someone far back gets drops" {
  let net = play(ace("hard"), ctx_for(0.0, 3.0, 0.0), 400, 3)
  assert_true(net.types[3] > 60) // lobs
  assert_true(net.types[3] < 340) // but not every time
  assert_true(net.types[4] == 0)
  let deep = play(ace("hard"), ctx_for(0.0, 14.5, 0.0), 400, 3)
  let usual = play(ace("hard"), ctx_for(0.0, 12.5, 0.0), 400, 3)
  assert_true(deep.types[4] > usual.types[4] * 2)
}

///|
test "the plan is reconsidered when the opponent comes in" {
  let ai = ace("normal")
  ai.planned_human_x = 0.0
  ai.planned_human_z = 12.0
  assert_true(!plan_outdated(ai, 1.0, 10.0))
  assert_true(plan_outdated(ai, 0.0, 4.0))
  assert_true(plan_outdated(ai, 3.0, 12.0))
}

///|
test "serves vary in place and spin, and second serves stay safe" {
  for level in ["easy", "normal", "hard"] {
    let ai = ace(level)
    let rng = @rng.Gauss::new(8)
    let spots = [0, 0, 0]
    let spins = [0, 0, 0]
    for i = 0; i < 300; i = i + 1 {
      begin_point(ai, 0.2, 0, rng)
      let s = choose_serve(ai, false, i % 2 == 0, rng)
      let k = match s.preset { Wide => 0; Body => 1; T => 2 }
      spots[k] = spots[k] + 1
      let q = match s.type_ { ServeFlat => 0; ServeKick => 1; ServeSlice => 2 }
      spins[q] = spins[q] + 1
      let second = choose_serve(ai, true, i % 2 == 0, rng)
      assert_true(second.row == 0.0)
      assert_true(second.power < 0.85)
    }
    for v in spots {
      assert_true(v > 45)
    }
    for v in spins {
      assert_true(v > 12)
    }
  }
}

///|
test "a habit is noticed and covered" {
  let ai = ace("hard")
  let (neutral, _) = waiting_spot(ai, 3.0)
  for i = 0; i < 12; i = i + 1 {
    ignore(i)
    note_direction(ai.mind, 3.0, -3.5) // always crosscourt
  }
  let (x, _) = waiting_spot(ai, 3.0)
  assert_true(x < neutral - 0.3)
}

///|
fn player(level : String, play : Play) -> Ai {
  create_ai(@shots.characters[4], level, play~)
}

///|
test "a playing style changes the decisions, not the player" {
  for level in ["easy", "normal", "hard"] {
    let usual = ace(level)
    assert_true(usual.play == AllRounder)
    for play in plays {
      let ai = player(level, play)
      assert_true(ai.stats.spd == usual.stats.spd && ai.stats.ctl == usual.stats.ctl)
      assert_true(ai.stats.net == usual.stats.net && ai.stats.srv == usual.stats.srv)
      assert_true(ai.diff.speed_mul == usual.diff.speed_mul)
      assert_true(ai.diff.pos_err == usual.diff.pos_err && ai.diff.react == usual.diff.react)
      assert_true(ai.diff.serve_q == usual.diff.serve_q)
    }
  }
}

///|
test "the serve-and-volleyer hits its first serve flat and always comes in behind it" {
  let rng = @rng.Gauss::new(31)
  for level in ["easy", "normal", "hard"] {
    let ai = player(level, ServeVolleyer)
    let mut second_rush = 0
    for i = 0; i < 200; i = i + 1 {
      begin_point(ai, 0.2, 0, rng)
      assert_true(choose_serve(ai, false, i % 2 == 0, rng).type_ is ServeFlat)
      assert_true(ai.at_net)
      begin_point(ai, 0.2, 0, rng)
      ignore(choose_serve(ai, true, i % 2 == 0, rng))
      if ai.at_net {
        second_rush = second_rush + 1
      }
    }
    assert_true(second_rush > 60 && second_rush < 140)
  }
}

///|
// How often the CPU follows a ball to the net, struck `depth` m from it.
fn approaches(play : Play, depth : Double) -> Int {
  let ai = player("normal", play)
  let rng = @rng.Gauss::new(17)
  let mut n = 0
  for i = 0; i < 300; i = i + 1 {
    begin_point(ai, 0.2, 0, rng)
    ignore(i)
    let look : Look = { ..easy_look(1.0), z: -depth }
    if choose_stroke(ai, ctx_for(0.0, 12.5, 0.0), look, rng).follow {
      n = n + 1
    }
  }
  n
}

///|
test "the baseliner never plans to come in; the others do, each in its way" {
  for depth in [4.0, 8.0, 11.0, 13.0] {
    assert_eq(approaches(Baseliner, depth), 0)
  }
  let rng = @rng.Gauss::new(5)
  let ai = player("hard", Baseliner)
  for i = 0; i < 200; i = i + 1 {
    begin_point(ai, 0.2, 0, rng)
    ignore(choose_serve(ai, false, i % 2 == 0, rng))
    assert_true(!ai.at_net)
  }
  let chance = approaches(AllRounder, 8.0)
  assert_true(chance > 60 && chance < 240)
  assert_true(approaches(ServeVolleyer, 8.0) > chance)
  assert_true(approaches(ServeVolleyer, 10.5) > approaches(AllRounder, 10.5))
}

///|
test "against a left-hander the backhand is on the other side" {
  let failing = fn(foe_hand : Double, backhand_fails : Bool) {
    let ai = create_ai(@shots.characters[4], "hard", foe_hand~)
    for i = 0; i < 40; i = i + 1 {
      ai.mind.struck = 1
      ai.mind.to_forehand = i % 2 == 0
      note_answer(ai.mind, ai.mind.to_forehand != backhand_fails && i % 6 < 4)
    }
    ai
  }
  // the share of balls to the opponent's left: more there when the wing failing
  // is a right-hander's backhand or a left-hander's forehand
  let to_left = fn(foe_hand : Double, backhand_fails : Bool) {
    let t = play(failing(foe_hand, backhand_fails), ctx_for(0.0, 12.5, 0.0), 600, 21)
    t.to_backhand.to_double() / (t.to_backhand + t.to_forehand).to_double()
  }
  assert_true(to_left(1.0, true) > to_left(1.0, false) + 0.2)
  assert_true(to_left(-1.0, false) > to_left(-1.0, true) + 0.2)
  // a wide serve from the deuce side goes to a left-hander's backhand
  let wide = fn(foe_hand : Double) {
    let ai = failing(foe_hand, true)
    let rng = @rng.Gauss::new(9)
    let mut n = 0
    let mut to_forehand = 0
    for i = 0; i < 300; i = i + 1 {
      ignore(i)
      ai.mind.last_spot = 0
      if choose_serve(ai, false, true, rng).preset is Wide {
        n = n + 1
        if ai.mind.to_forehand {
          to_forehand = to_forehand + 1
        }
      }
    }
    (n, to_forehand)
  }
  let (right, right_forehand) = wide(1.0)
  let (left, left_forehand) = wide(-1.0)
  assert_true(left > right + 40)
  assert_true(right_forehand == right && left_forehand == 0)
}
