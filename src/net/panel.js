// The screen where a code is made or entered.
const LETTERS = /[^A-Z0-9]/g;
const CODE_LENGTH = 6;

const CSS = `
#online { position: fixed; inset: 0; z-index: 70; display: none; align-items: center; justify-content: center;
  background: rgba(8, 12, 24, .82); color: #fff; font-family: sans-serif; pointer-events: auto; }
#online .op { width: min(440px, 92vw); max-height: 96vh; overflow: auto; text-align: center;
  display: flex; flex-direction: column; gap: 14px; align-items: center; padding: 18px; box-sizing: border-box; }
#online h2 { margin: 0; font-size: 26px; letter-spacing: 2px; }
#online p { margin: 0; line-height: 1.5; color: #cfd8ea; font-size: 15px; }
#online p.small { font-size: 12.5px; color: #9fb0cc; }
#online p.error { color: #ffb4a8; }
#online button { font: 700 16px sans-serif; min-width: 220px; min-height: 46px; padding: 10px 22px;
  border-radius: 10px; border: 1px solid rgba(255, 255, 255, .28); background: rgba(255, 255, 255, .1); color: #fff; cursor: pointer; }
#online button.main { background: #e8f24b; border-color: #e8f24b; color: #14203a; }
#online button:focus-visible, #online input:focus-visible { outline: 3px solid #7ec8ff; outline-offset: 2px; }
#online .code { font: 800 46px ui-monospace, Menlo, Consolas, monospace; letter-spacing: 8px; padding-left: 8px;
  color: #e8f24b; user-select: all; }
#online input { font: 800 34px ui-monospace, Menlo, Consolas, monospace; letter-spacing: 6px; text-align: center; width: 270px;
  padding: 8px; border-radius: 10px; border: 2px solid rgba(255, 255, 255, .4); background: #101a30; color: #fff; text-transform: uppercase; }
@media (max-height: 420px) { #online .op { gap: 8px; padding: 8px; } #online .code { font-size: 36px; } }
`;

export function createOnlinePanel({ onCreate, onJoin, onBack }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'online';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Online match');
  document.body.appendChild(root);

  const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
  const button = (text, onclick, main) => make('button', { type: 'button', textContent: text, onclick, className: main ? 'main' : '' });
  const para = (text, className = '') => make('p', { textContent: text, className });

  function show(title, ...parts) {
    const box = make('div', { className: 'op' });
    box.append(make('h2', { textContent: title }), ...parts);
    root.replaceChildren(box);
    root.style.display = 'flex';
    const first = box.querySelector('input, button.main, button');
    if (first) first.focus();
  }

  // the keys pressed here are not for the game (it has to hear of those let go)
  root.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.code === 'Escape') back();
  });

  // A tap that opened this screen ends with a click on whatever now lies under the
  // finger: only a press that began here counts. (Keys make clicks with detail 0.)
  let pressed = false;
  root.addEventListener('pointerdown', () => { pressed = true; }, true);
  root.addEventListener('click', (e) => {
    if (e.detail > 0 && !pressed) { e.stopPropagation(); e.preventDefault(); }
    pressed = false;
  }, true);

  function hide() {
    root.style.display = 'none';
    root.replaceChildren();
  }
  function back() {
    hide();
    onBack();
  }

  function join(error = '', code = '') {
    const input = make('input', {
      value: code, maxLength: CODE_LENGTH + 2, autocomplete: 'off', spellcheck: false, placeholder: 'CODE',
    });
    input.setAttribute('aria-label', 'Code');
    input.setAttribute('autocapitalize', 'characters');
    input.oninput = () => { input.value = input.value.toUpperCase().replace(LETTERS, '').slice(0, CODE_LENGTH); };
    const note = para(error, 'error');
    note.setAttribute('role', 'alert');
    const go = () => {
      const typed = input.value.toUpperCase().replace(LETTERS, '');
      if (typed.length === CODE_LENGTH) onJoin(typed);
      else { note.textContent = `A code has ${CODE_LENGTH} letters and digits.`; input.focus(); }
    };
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); // or it presses the button of the next screen, too
      go();
    });
    show('JOIN A MATCH', para('Enter the code that your opponent has given you.'), input, note,
      button('Join', go, true), button('Back', choose));
  }

  function choose() {
    show('ONLINE MATCH',
      para('One of you makes a code and tells it to the other. The other one enters it.'),
      button('Make a code', onCreate, true),
      button('Enter a code', () => join(), true),
      button('Back', back),
      para('The two browsers connect directly where they can, so each side can see the other’s IP address. '
        + 'Whoever makes the code chooses the number of games.', 'small'));
  }

  return {
    choose,
    join,
    code(code) {
      const copy = button('Copy', async () => {
        try {
          await navigator.clipboard.writeText(code);
          copy.textContent = 'Copied';
        } catch { copy.textContent = 'Select the code to copy it'; }
      }, true);
      show('YOUR CODE', make('div', { className: 'code', textContent: code }), copy,
        para('Tell it to your opponent and keep this page open. The match begins as soon as they enter it. The code is good for 30 minutes.'),
        button('Cancel', back));
    },
    busy: (text) => show('ONLINE MATCH', para(text), button('Cancel', back)),
    message: (text) => show('ONLINE MATCH', para(text), button('OK', back, true)),
    hide,
  };
}
