// FFI bindings to the JS render/sound/input host. JS backend only (.js.mbt).
// The Host is an opaque JS object { render, audio, ui, camera, input } built by
// the bootstrap and handed to the logic layer at init; MoonBit only ever passes
// it back to these externs. Doubles/Ints/Strings/Bool/FixedArray[Double] marshal
// zero-cost. An Array does not: with newer compilers it is an object of their own, no
// JavaScript array.

///|
#external
pub type Host

// ---------------- audio ----------------

///|
pub extern "js" fn host_sfx(h : Host, name : String) -> Unit = "(h,n)=>h.audio[n]()"

///|
// Racket contact at court position (x, z).
pub extern "js" fn host_sfx_hit(
  h : Host,
  speed : Double,
  shot : String,
  x : Double,
  z : Double,
  jammed : Bool,
  quality : Double,
) -> Unit =
  "(h,s,t,x,z,j,q)=>h.audio.sfxHit(s,t,x,z,j,q)"

///|
// Ball into a wall at (x, y, z), `speed` = how fast it went into it (m/s).
pub extern "js" fn host_wall_hit(
  h : Host,
  speed : Double,
  x : Double,
  y : Double,
  z : Double,
) -> Unit =
  "(h,s,x,y,z)=>h.onWallHit(s,x,y,z)"

///|
// Something worth a gasp happened in a rally; the audio decides if one comes.
pub extern "js" fn host_crowd_gasp(h : Host) -> Unit = "(h)=>h.audio.crowdGasp()"

///|
// The stands fall quiet for a point (true) or are free to talk again (false).
pub extern "js" fn host_crowd_hush(h : Host, on : Bool) -> Unit =
  "(h,on)=>h.audio.crowdHush(on)"

///|
pub extern "js" fn host_sfx_bounce(h : Host, speed : Double, surface : String, x : Double, z : Double) -> Unit =
  "(h,s,id,x,z)=>h.audio.sfxBounce(s,id,x,z)"

///|
// Ball into the net at x; tape = it clipped the band at the top.
pub extern "js" fn host_sfx_net(h : Host, speed : Double, tape : Bool, x : Double) -> Unit =
  "(h,s,t,x)=>h.audio.sfxNet(s,t,x)"

///|
pub extern "js" fn host_sfx_crowd(h : Host, intensity : Double) -> Unit =
  "(h,i)=>h.audio.sfxCrowd(i)"

///|
// Short mid-rally crowd reaction ("groan"|"cheer"|"ooh"), 0..1 intensity.
pub extern "js" fn host_sfx_crowd_react(h : Host, kind : String, intensity : Double) -> Unit =
  "(h,k,i)=>{h.audio.sfxCrowdReact(k,i);h.onCrowdReact(k)}"

///|
// Spawn a bounce dust puff + skid mark at the ground bounce point (render-only).
pub extern "js" fn host_bounce_fx(h : Host, x : Double, z : Double, speed : Double, surface : String) -> Unit =
  "(h,x,z,s,id)=>h.render.bounceFx(x,z,s,id)"

///|
// The human's racket met the ball at (x, y, z); index 0..1 = how good the shot
// was (@shots.shot_index), which picks the colour and size of the burst.
pub extern "js" fn host_hit_fx(h : Host, x : Double, y : Double, z : Double, index : Double) -> Unit =
  "(h,x,y,z,i)=>h.render.hitFx(x,y,z,i)"

///|
// A bounce within a few cm of a singles boundary → Hawk-Eye review inset.
pub extern "js" fn host_close_call(h : Host, x : Double, z : Double, is_in : Bool) -> Unit =
  "(h,x,z,i)=>h.ui.hawkEye(x,z,i)"

// ---------------- presentation / drama signals (output-only) ----------------

///|
// The dramatic situation of the upcoming point ("match"|"break"|"deuce"|"normal").
pub extern "js" fn host_point_situation(h : Host, kind : String) -> Unit =
  "(h,k)=>h.onPointSituation(k)"

///|
// Normalized 0..1 tension, fanned out to crowd/music/camera by the host.
pub extern "js" fn host_tension(h : Host, value : Double) -> Unit =
  "(h,v)=>h.onTension(v)"

///|
// Emitted at point end describing why the point was notable (replay/highlights).
pub extern "js" fn host_point_highlight(
  h : Host,
  winner : Int,
  is_break : Bool,
  is_set : Bool,
  is_match : Bool,
  rally_len : Int,
) -> Unit =
  "(h,w,b,s,m,r)=>h.onPointHighlight(w,b,s,m,r)"

// ---------------- match lifecycle ----------------

///|
pub extern "js" fn host_start_match(
  h : Host,
  surface_id : String,
  p_idx : Int,
  c_idx : Int,
  left_handed : Bool, // the human
  foe_left_handed : Bool,
) -> Unit =
  "(h,s,p,c,l,f)=>{h.render.startMatch(s,p,c,l,f);h.audio.ambient(true);h.onMatchStart()}"

///|
pub extern "js" fn host_teardown_match(h : Host) -> Unit =
  "(h)=>{h.render.teardownMatch();h.audio.ambient(false)}"

// ---------------- render: ball ----------------

///|
pub extern "js" fn host_set_ball(
  h : Host,
  active : Bool,
  px : Double,
  py : Double,
  pz : Double,
  sx : Double,
  sy : Double,
  sz : Double,
) -> Unit =
  "(h,a,px,py,pz,sx,sy,sz)=>h.render.setBall(a,px,py,pz,sx,sy,sz)"

///|
pub extern "js" fn host_show_landing(h : Host, x : Double, z : Double) -> Unit =
  "(h,x,z)=>h.render.showLanding(x,z)"

///|
pub extern "js" fn host_hide_landing(h : Host) -> Unit = "(h)=>h.render.hideLanding()"

///|
pub extern "js" fn host_set_sweet(
  h : Host,
  show : Bool,
  x : Double,
  y : Double,
  z : Double,
  cd_show : Bool,
  cd_frac : Double,
  cd_good : Bool,
) -> Unit =
  "(h,s,x,y,z,cs,f,g)=>h.render.setSweet(s,x,y,z,cs,f,g)"

// trail: flat [x,y,z,afterBounce, ...]; ideal_idx / ideal_idx2 mark the rising
// and descending waist-height contact points (either may be -1).
///|
pub extern "js" fn host_show_trail_ffi(
  h : Host,
  pts : FixedArray[Double],
  ideal_idx : Int,
  ideal_idx2 : Int,
) -> Unit =
  "(h,a,i,j)=>h.render.showTrail(a,i,j)"

pub fn host_show_trail(
  h : Host,
  pts : Array[Double],
  ideal_idx : Int,
  ideal_idx2 : Int,
) -> Unit {
  host_show_trail_ffi(h, FixedArray::from_array(pts), ideal_idx, ideal_idx2)
}

///|
pub extern "js" fn host_hide_trail(h : Host) -> Unit = "(h)=>h.render.hideTrail()"

// ---------------- render: players ----------------

///|
pub extern "js" fn host_set_player(
  h : Host,
  side : Int,
  x : Double,
  z : Double,
  vx : Double,
  vz : Double,
) -> Unit =
  "(h,s,x,z,vx,vz)=>h.render.setPlayer(s,x,z,vx,vz)"

///|
// Between-points celebration on the rig ("big" fist pump | "point").
pub extern "js" fn host_celebrate(h : Host, side : Int, kind : String) -> Unit =
  "(h,s,k)=>h.render.celebrate(s,k)"

///|
pub extern "js" fn host_start_swing(h : Host, side : Int, ty : String, fh : Bool, motion : String) -> Unit =
  "(h,s,t,fh,m)=>{h.render.startSwing(s,t,fh,m);h.onSwing(s,t)}"

///|
// The toss goes up (on) or the server takes the stance (off). `kind` is the serve
// that is planned: "flat" | "topspin" | "slice".
pub extern "js" fn host_serve_anim(h : Host, side : Int, on : Bool, kind : String) -> Unit =
  "(h,s,on,k)=>h.render.serveAnim(s,on,k)"

///|
// The serve is struck, as this kind; a human may have changed their mind.
pub extern "js" fn host_serve_struck(h : Host, side : Int, kind : String) -> Unit =
  "(h,s,k)=>h.render.serveStruck(s,k)"

///|
// extra = how much further (m) the reach goes right now, for a smash.
pub extern "js" fn host_reach_color(h : Host, in_reach : Bool, extra : Double) -> Unit =
  "(h,r,e)=>h.render.setReachColor(r,e)"

///|
pub extern "js" fn host_open_court(
  h : Host,
  show : Bool,
  x : Double,
  z : Double,
) -> Unit =
  "(h,s,x,z)=>h.render.setOpenCourt(s,x,z)"

// ---------------- camera ----------------
// The camera reads the latest player/ball positions the logic already pushed.

///|
pub extern "js" fn host_camera_update(h : Host, dt : Double, mode : String) -> Unit =
  "(h,dt,m)=>h.camera.update(dt,m)"

///|
pub extern "js" fn host_camera_snap(h : Host, mode : String) -> Unit =
  "(h,m)=>h.camera.snap(m)"

///|
pub extern "js" fn host_serve_look_x(h : Host, x : Double) -> Unit =
  "(h,x)=>h.camera.setServeLookX(x)"

// ---------------- ui: menus ----------------
// The card display data lives in the JS UI keyed by index (same order as the
// MoonBit lists); MoonBit passes the selected index + the screen.

// Screen 1: the consolidated setup screen. `is_practice` picks the mode; the
// rest are the current selections (the JS UI owns the label arrays). `row` is
// the focused row index within the mode-dependent row list.
///|
pub extern "js" fn host_show_setup(
  h : Host,
  mode : Int, // 0 match, 1 practice, 2 online
  row : Int,
  surface : Int,
  difficulty : Int,
  play : Int,
  games_idx : Int,
  assist : Int,
  hand : Int,
  feed : Int,
  shot : Int,
  depth : Int,
) -> Unit =
  "(h,m,r,su,d,pl,g,a,ha,f,sh,de)=>h.ui.showSetup(m,r,su,d,pl,g,a,ha,f,sh,de)"

// Screen 2: pick your player + opponent. `sel` is the focused section
// (0 = you, 1 = opponent); player/opp are the chosen character indices.
///|
pub extern "js" fn host_show_players(h : Host, sel : Int, player : Int, opp : Int) -> Unit =
  "(h,s,p,o)=>h.ui.showPlayers(s,p,o)"

///|
// Title / brand entry screen (option b). No args — the JS UI owns the markup.
pub extern "js" fn host_show_title(h : Host) -> Unit = "(h)=>h.ui.showTitle()"

// practice HUD: a single read-out line replacing the scoreboard
///|
pub extern "js" fn host_practice_hud(h : Host, label : String) -> Unit =
  "(h,l)=>h.ui.practiceHud(l)"

///|
pub extern "js" fn host_show_pause(h : Host) -> Unit = "(h)=>h.ui.showPause()"

///|
pub extern "js" fn host_hide_pause(h : Host) -> Unit = "(h)=>h.ui.hidePause()"

///|
pub extern "js" fn host_hide_menu(h : Host) -> Unit = "(h)=>h.ui.hideMenu()"

///|
// stats is a ';'-separated list of "Label\tYou\tOpp" rows for the end screen.
pub extern "js" fn host_show_results(
  h : Host,
  win : String,
  lose : String,
  games : String,
  player_won : Bool,
  difficulty : String,
  stats : String,
) -> Unit =
  "(h,w,l,g,pw,d,s)=>h.ui.showResults(w,l,g,pw,d,s)"

// ---------------- ui: hud ----------------

///|
pub extern "js" fn host_show_hud(h : Host) -> Unit = "(h)=>h.ui.showHUD()"

///|
pub extern "js" fn host_hide_hud(h : Host) -> Unit = "(h)=>h.ui.hideHUD()"

///|
pub extern "js" fn host_update_score(
  h : Host,
  games : String,
  points : String,
  p : String,
  c : String,
  serve_no : Int,
) -> Unit =
  "(h,g,pt,p,c,n)=>h.ui.updateScore(g,pt,p,c,n)"

///|
pub extern "js" fn host_banner(h : Host, text : String) -> Unit = "(h,t)=>h.ui.banner(t)"

///|
pub extern "js" fn host_toast(h : Host, text : String, ms : Int) -> Unit =
  "(h,t,ms)=>h.ui.toast(t,ms)"

///|
pub extern "js" fn host_flash_shot(h : Host, ty : String) -> Unit = "(h,t)=>h.ui.flashShot(t)"

///|
pub extern "js" fn host_serve_speed_toast(h : Host, kmh : Double) -> Unit =
  "(h,k)=>h.ui.serveSpeedToast(k)"

// serve type + speed combined (shown when the user serves)
///|
pub extern "js" fn host_serve_info(h : Host, ty : String, kmh : Double) -> Unit =
  "(h,t,k)=>{h.ui.serveInfo(t,k);h.input.haptic(80)}"

// The human's stroke: its name and pace, a word on what cost the contact most
// ("" = nothing) and the hitting-point quality 0..100 (-1 = nothing was hit).
///|
pub extern "js" fn host_contact(
  h : Host,
  label : String,
  kmh : Double,
  note : String,
  q : Int,
) -> Unit =
  "(h,l,k,n,q)=>{h.ui.contact(l,k,n,q);if(q>=0)h.onContact(k,q)}"

///|
pub extern "js" fn host_set_recommended_shot(h : Host, ty : String) -> Unit =
  "(h,t)=>h.ui.setRecommendedShot(t)"

// name in {toss, timing, height}
///|
pub extern "js" fn host_gauge(
  h : Host,
  name : String,
  frac : Double,
  lo : Double,
  hi : Double,
  good : Bool,
) -> Unit =
  "(h,n,f,lo,hi,g)=>h.ui.gauge(n,f,lo,hi,g)"

///|
pub extern "js" fn host_hide_gauge(h : Host, name : String) -> Unit =
  "(h,n)=>h.ui.hideGauge(n)"

// charge feedback: frac in [0,1] of the charge ceiling. Rendered as a growing
// aura around the human rig (not a HUD bar), so its size encodes the charge.
///|
pub extern "js" fn host_charge(h : Host, frac : Double) -> Unit =
  "(h,f)=>h.render.setAura(f)"

///|
pub extern "js" fn host_hide_charge(h : Host) -> Unit = "(h)=>h.render.hideAura()"

///|
pub extern "js" fn host_move_hint(h : Host, dx : Double, dz : Double) -> Unit =
  "(h,dx,dz)=>h.ui.moveHint(dx,dz)"

///|
pub extern "js" fn host_hide_move_hint(h : Host) -> Unit = "(h)=>h.ui.hideMoveHint()"

// ---------------- input (pull) ----------------

///|
pub extern "js" fn host_was_pressed(h : Host, code : String) -> Bool = "(h,c)=>h.input.wasPressed(c)"

///|
pub extern "js" fn host_move_x(h : Host) -> Double = "(h)=>h.input.moveX()"

///|
pub extern "js" fn host_move_z(h : Host) -> Double = "(h)=>h.input.moveZ()"

// "" | "flat" | "topspin" | "slice"
///|
pub extern "js" fn host_shot_key(h : Host) -> String = "(h)=>h.input.shotKey()"

// currently-held shot key (for hold-to-charge): "" | "flat" | "topspin" | ...
///|
pub extern "js" fn host_shot_held(h : Host) -> String = "(h)=>h.input.shotHeld()"

///|
pub extern "js" fn host_is_down(h : Host, code : String) -> Bool =
  "(h,c)=>h.input.isDown(c)"

// Touch-selected shot types (mobile D/F/T/S picker): "drop" | "flat" | "topspin" | "slice".
// Serve and stroke are remembered independently on the JS side.
///|
pub extern "js" fn host_touch_stroke(h : Host) -> String =
  "(h)=>h.input.touchStroke()"

///|
pub extern "js" fn host_touch_serve(h : Host) -> String =
  "(h)=>h.input.touchServe()"

// Tell the UI which shot-type selection is active now: "serve" | "stroke".
///|
pub extern "js" fn host_set_shot_context(h : Host, c : String) -> Unit =
  "(h,c)=>h.ui.setShotContext(c)"

// ---------------- assist persistence ----------------

///|
pub extern "js" fn host_load_assist(h : Host) -> String = "(h)=>h.loadAssist()"

///|
pub extern "js" fn host_save_assist(h : Host, level : String) -> Unit = "(h,l)=>h.saveAssist(l)"

// ---------------- playing hand persistence ----------------
// "right" | "left"; anything else (or a host without it) means the default.

///|
pub extern "js" fn host_load_hand(h : Host) -> String = "(h)=>h.loadHand?h.loadHand():''"

///|
pub extern "js" fn host_save_hand(h : Host, hand : String) -> Unit =
  "(h,v)=>{if(h.saveHand)h.saveHand(v)}"

///|
// Which view the player used last: "court" | "high" | "eye"; "" if unknown.
pub extern "js" fn host_load_view(h : Host) -> String = "(h)=>h.loadView?h.loadView():''"

///|
// The player went on to the next view.
pub extern "js" fn host_view_changed(h : Host, view : String) -> Unit =
  "(h,v)=>{if(h.viewChanged)h.viewChanged(v)}"

// ---------------- dives ----------------

///|
// A player takes off: which way, and where (m) and in how many seconds the ball is met.
pub extern "js" fn host_dive(
  h : Host,
  side : Int,
  dx : Double,
  dz : Double,
  x : Double,
  y : Double,
  z : Double,
  t : Double,
) -> Unit =
  "(h,s,dx,dz,x,y,z,t)=>{if(h.dive)h.dive(s,dx,dz,x,y,z,t)}"

///|
// Would a dive get the ball that a swing will not? 0 no, 1 soon, 2 now.
pub extern "js" fn host_dive_cue(h : Host, level : Int) -> Unit =
  "(h,n)=>{if(h.diveCue)h.diveCue(n)}"

// ---------------- the last match's settings ----------------

///|
// "difficulty,style,games" as indices; "" if unknown.
pub extern "js" fn host_load_setup(h : Host) -> String = "(h)=>h.loadSetup?h.loadSetup():''"

///|
pub extern "js" fn host_save_setup(h : Host, difficulty : Int, style : Int, games : Int) -> Unit =
  "(h,d,s,g)=>{if(h.saveSetup)h.saveSetup(`${d},${s},${g}`)}"

// ---------------- a match against another computer ----------------
// (a host without `online` has no such matches)

///|
pub extern "js" fn host_online_offered(h : Host) -> Bool = "(h)=>!!h.online"

///|
// The player wants an online match: make a code, or enter one.
pub extern "js" fn host_online_open(h : Host, games : Int, left_handed : Bool) -> Unit =
  "(h,g,l)=>h.online.open(g,l)"

///|
pub extern "js" fn host_online_send(
  h : Host,
  kind : String,
  text : String,
  data : FixedArray[Double],
) -> Unit =
  "(h,k,t,d)=>h.online.send(k,t,d)"

///|
// Seconds that a message takes to the other side and back, as measured.
pub extern "js" fn host_online_rtt(h : Host) -> Double = "(h)=>h.online.rtt()"

///|
// A line on the screen about the other side; "" takes it away.
pub extern "js" fn host_online_note(h : Host, text : String) -> Unit =
  "(h,t)=>h.online.note(t)"

///|
pub extern "js" fn host_online_leave(h : Host) -> Unit = "(h)=>h.online.leave()"

///|
// The two computers do not agree on the score any more.
pub extern "js" fn host_online_broken(h : Host) -> Unit = "(h)=>h.online.broken()"
